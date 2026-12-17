/**
 * Runs the intake dataset (evals/intake/cases.json) through the reading workflow on your local model. Each case gets its own
 * temporary database and a fake chat, so nothing reaches Telegram and nothing is kept outside the temporary folder. The Claude
 * side is unusable here, so a Claude call would fail rather than spend money. It is not part of `npm run check`: it calls your
 * local model, so a run takes several minutes. Each run is written to reports/eval/.
 *
 *   node --experimental-strip-types --no-warnings=ExperimentalWarning scripts/eval-intake.ts [--repeats 2] [--only id,id] [--think off] [--label name]
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, paths } from "../src/config.ts";
import { ollamaClient, reasoningOf } from "../src/models/ollama.ts";
import { type Harness, harness } from "../test/workflows/harness.ts";
import { type Case, type Observed, type Step, judgeOutcome, parseCases } from "./eval-cases.ts";

interface Outcome extends Observed {
	id: string;
	run: number;
	pass: boolean;
	why: string[];
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
function flag(name: string): string | undefined {
	const at = args.indexOf(`--${name}`);
	return at >= 0 ? args[at + 1] : undefined;
}

const repeats = Number(flag("repeats") ?? "2");
const only = flag("only")?.split(",");
const think = flag("think") ?? CONFIG.models.local.reasoningEffort;
const label = flag("label") ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

const cases: Case[] = parseCases(JSON.parse(readFileSync(join(root, "evals/intake/cases.json"), "utf8")));
const selected = only === undefined ? cases : cases.filter((c) => only.includes(c.id));
const local = ollamaClient({ url: paths().ollamaUrl, maxTokens: CONFIG.models.local.maxTokens, think: reasoningOf(think) });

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

/** Waits until the workflow has said something and then been quiet for three seconds, or gives up after a minute. */
async function settle(h: Harness): Promise<void> {
	const start = Date.now();
	let seen = -1;
	let quietSince = start;
	while (Date.now() - start < 60_000) {
		const now = h.sent.length + questionCount(h);
		if (now !== seen) {
			seen = now;
			quietSince = Date.now();
		} else if (now > 0 && Date.now() - quietSince >= 3_000) {
			return;
		}
		await sleep(250);
	}
}

/** The messages of a case, in order: its one message, or its conversation. */
function stepsOf(c: Case): Step[] {
	return c.messages ?? [{ text: c.message ?? "" }];
}

async function runCase(c: Case, run: number): Promise<Outcome> {
	const h = await harness(local);
	try {
		const steps = stepsOf(c);
		let questionsBeforeLast = 0;
		for (const [i, step] of steps.entries()) {
			// The bot's last sent message has ID 1000 + the number sent so far (see the fake chat).
			const replyTo = step.reply === "previous" ? 1000 + h.sent.length : undefined;
			const command = step.text.startsWith("/") ? step.text.slice(1).split(" ")[0] : undefined;
			questionsBeforeLast = questionCount(h);
			await h.workflows.take(h.message(i + 1, step.text, { replyTo, command }));
			await settle(h);
		}
		await h.sweep();
		await settle(h);
		const replies = h.sent.map((item) => item.text ?? "");
		const observed: Observed = {
			stored: storedKgs(h),
			questions: questionCount(h) - questionsBeforeLast,
			replies,
			readFailed: replies.some((text) => text === CONFIG.intake.readFailedText || text === CONFIG.intake.stillUnsureText),
		};
		const why = judgeOutcome(c, observed);
		return { id: c.id, run, ...observed, pass: why.length === 0, why };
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
console.log(`\n${all.filter((o) => o.pass).length} of ${all.length} runs passed (${selected.length} cases, ${repeats} runs each). Written to ${file}`);
for (const c of selected) {
	const runs = results.get(c.id) ?? [];
	const passed = runs.filter((o) => o.pass).length;
	if (passed < runs.length) console.log(`  ${c.id}: ${passed} of ${runs.length}`);
}
process.exit(0);
