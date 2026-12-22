/**
 * Runs the intake dataset (evals/intake/cases.json) through the reading workflow on your local model. Each case gets its own
 * temporary database and a fake chat, so nothing reaches Telegram and nothing is kept outside the temporary folder. The Claude
 * side is unusable here, so a Claude call would fail rather than spend money. It is not part of `npm run check`: it calls your
 * local model, so a run takes several minutes. Each run is written to reports/eval/, with every local model call of the case; the
 * cases are synthetic, so the report holds no personal data.
 *
 *   node --experimental-strip-types --no-warnings=ExperimentalWarning scripts/eval-intake.ts [--repeats 2] [--only id,id] [--think off] [--label name] [--model name] [--max-tokens n] [--temperature t] [--small | --long | --prompts file]
 *
 * --model runs another ollama model than models.local.text. The prompts are the code's own, so the eval tests what the service runs.
 * For teaching runs, --small uses the model's short set from config (eval.models), --long its long set, and --prompts a file of its own. A model that cannot take a reasoning setting runs without one. The
 * speed of each case comes from ollama's own timings (tokens per second, load time), and the end of the run prints the totals.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, paths } from "../src/config.ts";
import { localDay } from "../src/core/day.ts";
import { type LocalChat, type LocalClient, ollamaClient, reasoningOf } from "../src/models/ollama.ts";
import { openNutrition } from "../src/workflows/food/nutrition/search.ts";
import { READER_RULES } from "../src/workflows/weight/prompts.ts";
import { currentTrainings } from "../src/store/trainings.ts";
import { type Harness, harness } from "../test/workflows/harness.ts";
import { type Case, type Observed, type Step, type TracedCall, judgeOutcome, parseCases, settled, tracing } from "./eval-cases.ts";

/** Ollama's timings for the calls of one case. Times are in milliseconds. */
interface Speed {
	wallMs: number;
	loadMs: number;
	promptTokens: number;
	promptMs: number;
	evalTokens: number;
	evalMs: number;
}

interface Outcome extends Observed {
	id: string;
	run: number;
	pass: boolean;
	why: string[];
	calls: TracedCall[];
	model: string;
	speed: Speed;
	/** The reasoning text of each local call, as ollama returned it (empty when the model gave none). */
	thinking: string[];
}

const NO_SPEED: Speed = { wallMs: 0, loadMs: 0, promptTokens: 0, promptMs: 0, evalTokens: 0, evalMs: 0 };

/** The timings of one ollama reply (its durations are in nanoseconds). */
function speedOf(response: unknown): Speed {
	const r = (response ?? {}) as Record<string, number | undefined>;
	const ms = (ns: number | undefined) => (ns ?? 0) / 1e6;
	return {
		wallMs: ms(r.total_duration),
		loadMs: ms(r.load_duration),
		promptTokens: r.prompt_eval_count ?? 0,
		promptMs: ms(r.prompt_eval_duration),
		evalTokens: r.eval_count ?? 0,
		evalMs: ms(r.eval_duration),
	};
}

function addSpeed(a: Speed, b: Speed): Speed {
	return {
		wallMs: a.wallMs + b.wallMs,
		loadMs: a.loadMs + b.loadMs,
		promptTokens: a.promptTokens + b.promptTokens,
		promptMs: a.promptMs + b.promptMs,
		evalTokens: a.evalTokens + b.evalTokens,
		evalMs: a.evalMs + b.evalMs,
	};
}

/** Whether the model takes ollama's reasoning setting. Some models answer "does not support thinking" to it. */
async function takesReasoning(url: string, model: string): Promise<boolean> {
	const res = await fetch(`${url}/api/chat`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ model, stream: false, think: "low", messages: [{ role: "user", content: "ok" }], options: { num_predict: 8 } }),
	});
	const json = (await res.json()) as { error?: string };
	return json.error === undefined;
}

/** How long one case may run before it is marked as timed out. */
const LIMIT_MS = 180_000;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
function flag(name: string): string | undefined {
	const at = args.indexOf(`--${name}`);
	return at >= 0 ? args[at + 1] : undefined;
}

const repeats = Number(flag("repeats") ?? "2");
const only = flag("only")?.split(",");
const label = flag("label") ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

const cases: Case[] = parseCases(JSON.parse(readFileSync(join(root, "evals/intake/cases.json"), "utf8")));
const selected = only === undefined ? cases : cases.filter((c) => only.includes(c.id));
/** One model's run settings: from config (eval.models), with the defaults for the rest. */
interface RunSettings {
	think?: string;
	maxTokens?: number;
	temperature?: number;
	prompts?: string;
	smallPrompts?: string;
}
const model = flag("model") ?? CONFIG.models.local.text;
const entry: RunSettings = (CONFIG.eval.models as Record<string, RunSettings>)[model] ?? {};
const run: RunSettings = { ...CONFIG.eval.defaults, ...entry };
const think = flag("think") ?? String(run.think);
const url = paths().ollamaUrl;
const reasons = await takesReasoning(url, model);
/** Eval-only overrides: the output limit (num_predict) and a fixed temperature for every local call. */
const maxTokens = Number(flag("max-tokens") ?? run.maxTokens);
const temperature = flag("temperature") === undefined ? run.temperature : Number(flag("temperature"));
/** Eval-only prompt set for teaching one model: the router's and the weight reader's rules, from --small, --long or --prompts. None by default: the code's prompts run. */
interface PromptSet {
	router?: string;
	reader?: string;
}
const small = args.includes("--small");
const long = args.includes("--long");
if (small && run.smallPrompts === undefined) throw new Error(`No small prompt set for ${model} in config.json (eval.models)`);
if (long && run.prompts === undefined) throw new Error(`No long prompt set for ${model} in config.json (eval.models)`);
const promptPath = small ? run.smallPrompts : long ? run.prompts : undefined;
const promptsFile = flag("prompts") ?? (promptPath === undefined ? undefined : join(root, promptPath));
const prompts: PromptSet = promptsFile === undefined ? {} : JSON.parse(readFileSync(promptsFile, "utf8"));

/** The chat with the prompt set's rules in place of the workflow's, for the router and the reader. */
function withPrompts(chat: LocalChat): LocalChat {
	const items = chat.items.map((item) => {
		if (item.part !== "rules") return item;
		if (prompts.router !== undefined && item.text.startsWith("You route one message")) return { ...item, text: prompts.router };
		// Only the weight reader's rules: the food reader's start with the same words, and keep their own (ticket 16).
		if (prompts.reader !== undefined && item.text === READER_RULES) return { ...item, text: prompts.reader };
		return item;
	});
	return { ...chat, items };
}

/** The reasoning text of one ollama reply, if the model wrote any. */
function thinkingOf(response: unknown): string {
	const message = (response as { message?: { thinking?: string } } | undefined)?.message;
	return message?.thinking ?? "";
}
const local = ollamaClient({
	url,
	maxTokens,
	contextWindow: CONFIG.models.local.contextWindow,
	think: reasons ? reasoningOf(think) : undefined,
});
console.log(`model ${model}: reasoning ${reasons ? think : "not supported, run without it"}`);
/** The food list (ticket 16), opened once and read-only, when it is installed: without it food cases log nothing. */
const nutrition = existsSync(paths().nutrition) ? openNutrition(paths().nutrition) : undefined;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function questionCount(h: Harness): number {
	return Number(h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n ?? 0);
}

/** The kilograms of the current weights: the rows nobody superseded. */
function storedKgs(h: Harness): number[] {
	return h.db
		.prepare("SELECT kg FROM weights WHERE superseded_by IS NULL ORDER BY id")
		.all()
		.map((row) => Number(row.kg));
}

/** The texts of the questions with no answer: the questions still open at the end of a case. */
function openQuestionsOf(h: Harness): string[] {
	return h.db
		.prepare("SELECT question FROM questions WHERE answered_at IS NULL")
		.all()
		.map((row) => String(row.question));
}

/** The current weights with the local day each was measured on (the Mac's zone), in stored order. */
function storedDaysOf(h: Harness): Array<{ kg: number; day: string }> {
	return h.db
		.prepare("SELECT kg, measured_at FROM weights WHERE superseded_by IS NULL ORDER BY id")
		.all()
		.map((row) => ({ kg: Number(row.kg), day: localDay(String(row.measured_at), undefined) }));
}

/** The text of each current training: its sport and its exercises' names (ticket 17). */
function storedTrainingsOf(h: Harness): string[] {
	return currentTrainings(h.db, CONFIG.training.reader.records).map((training) => [training.sport, ...new Set(training.sets.map((set) => set.exercise))].join(" "));
}

/** The names of the items of the current meals, in stored order (ticket 16). */
function storedFoodsOf(h: Harness): string[] {
	return h.db
		.prepare("SELECT meal_items.name FROM meal_items JOIN meals ON meals.id = meal_items.meal_id WHERE meals.superseded_by IS NULL ORDER BY meals.id, meal_items.n")
		.all()
		.map((row) => String(row.name));
}

/** Waits until no task can make progress on its own (settled on two polls in a row). False when the limit passes first. */
async function waitSettled(h: Harness): Promise<boolean> {
	const start = Date.now();
	let quietPolls = 0;
	while (Date.now() - start < LIMIT_MS) {
		quietPolls = settled(await h.runtime().live()) ? quietPolls + 1 : 0;
		if (quietPolls >= 2) return true;
		await sleep(250);
	}
	return false;
}

/** The messages of a case, in order: its one message, or its conversation. */
function stepsOf(c: Case): Step[] {
	return c.messages ?? [{ text: c.message ?? "" }];
}

async function runCase(c: Case, run: number): Promise<Outcome> {
	const calls: TracedCall[] = [];
	const timings: Speed[] = [];
	const thinking: string[] = [];
	// Runs the chosen model (the workflow names models.local.text) and keeps ollama's timings and reasoning for each call.
	const measured: LocalClient = async (chat) => {
		const reply = await local({ ...withPrompts(chat), model, temperature: temperature ?? chat.temperature });
		timings.push(speedOf(reply.response));
		thinking.push(thinkingOf(reply.response));
		return reply;
	};
	const h = await harness(tracing(measured, calls), undefined, { nutrition });
	try {
		const steps = stepsOf(c);
		let questionsBeforeLast = 0;
		let timedOut = false;
		for (const [i, step] of steps.entries()) {
			// The bot's last sent message has ID 1000 + the number sent so far (see the fake chat).
			const replyTo = step.reply === "previous" ? 1000 + h.sent.length : undefined;
			const command = step.text.startsWith("/") ? step.text.slice(1).split(" ")[0] : undefined;
			questionsBeforeLast = questionCount(h);
			await h.workflows.take(h.message(i + 1, step.text, { replyTo, command }));
			timedOut ||= !(await waitSettled(h));
		}
		await h.sweep();
		timedOut ||= !(await waitSettled(h));
		const replies = h.sent.map((item) => item.text ?? "");
		const observed: Observed = {
			stored: storedKgs(h),
			questions: questionCount(h) - questionsBeforeLast,
			openQuestions: openQuestionsOf(h),
			storedDays: storedDaysOf(h),
			storedFoods: storedFoodsOf(h),
			storedTrainings: storedTrainingsOf(h),
			sentAt: h.message(0, "").sentAt,
			replies,
			readFailed: replies.some((text) => text === CONFIG.intake.readFailedText || text === CONFIG.intake.stillUnsureText),
			timedOut,
		};
		const why = judgeOutcome(c, observed);
		const speed = timings.reduce(addSpeed, NO_SPEED);
		return { id: c.id, run, ...observed, pass: why.length === 0, why, calls, model, speed, thinking };
	} finally {
		await h.close();
	}
}

mkdirSync(join(root, "reports/eval"), { recursive: true });
const file = join(root, "reports/eval", `intake-${label}.jsonl`);
writeFileSync(file, "");
const results = new Map<string, Outcome[]>();
for (let run = 1; run <= repeats; run++) {
	for (const c of selected) {
		const outcome = await runCase(c, run);
		appendFileSync(file, `${JSON.stringify(outcome)}\n`);
		results.set(c.id, [...(results.get(c.id) ?? []), outcome]);
		const detail = outcome.pass ? "" : `: ${outcome.why.join("; ")}; replies: ${outcome.replies.join(" | ").slice(0, 200)}`;
		console.log(`${outcome.pass ? "pass" : "FAIL"} run ${run} ${c.id}${detail}`);
	}
}

const all = [...results.values()].flat();
const total = all.map((o) => o.speed).reduce(addSpeed, NO_SPEED);
const perSecond = (tokens: number, ms: number) => (ms > 0 ? (tokens / ms) * 1000 : 0);
console.log(`\n${all.filter((o) => o.pass).length} of ${all.length} runs passed (${selected.length} cases, ${repeats} runs each). Written to ${file}`);
console.log(`${model}: ${perSecond(total.evalTokens, total.evalMs).toFixed(1)} output tok/s, ${perSecond(total.promptTokens, total.promptMs).toFixed(1)} prompt tok/s, ${(total.loadMs / 1000).toFixed(1)} s loading, ${(total.wallMs / 1000).toFixed(0)} s model time`);
for (const c of selected) {
	const runs = results.get(c.id) ?? [];
	const passed = runs.filter((o) => o.pass).length;
	if (passed < runs.length) console.log(`  ${c.id}: ${passed} of ${runs.length}`);
}
process.exit(0);
