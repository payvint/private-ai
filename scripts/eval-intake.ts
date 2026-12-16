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

interface Expect {
	/**
	 * The kilograms that must be stored, in any order, each within 0.2 kg. Storing nothing is also right when a question is asked
	 * instead: asking when unsure is a valid reply, so a question passes where a store was expected. Nothing stored and no question
	 * is a silent miss, and fails.
	 */
	stores: number[];
	/** Whether a question may, must, or must not be asked. */
	question: "forbidden" | "allowed" | "required";
}

interface Case {
	id: string;
	message: string;
	expect: Expect;
}

interface Outcome {
	id: string;
	run: number;
	stored: number[];
	questions: number;
	asked: boolean;
	replies: string[];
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

const cases = JSON.parse(readFileSync(join(root, "evals/intake/cases.json"), "utf8")) as Case[];
const selected = only === undefined ? cases : cases.filter((c) => only.includes(c.id));
const local = ollamaClient({ url: paths().ollamaUrl, maxTokens: CONFIG.models.local.maxTokens, think: reasoningOf(think) });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function questionCount(h: Harness): number {
	return Number(h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n ?? 0);
}

function storedKgs(h: Harness): number[] {
	return h.db
		.prepare("SELECT kg FROM weights ORDER BY id")
		.all()
		.map((row) => Number(row.kg));
}

function sameKgs(actual: number[], expected: number[]): boolean {
	if (actual.length !== expected.length) return false;
	const sortedActual = [...actual].sort((a, b) => a - b);
	const sortedExpected = [...expected].sort((a, b) => a - b);
	return sortedActual.every((value, i) => Math.abs(value - (sortedExpected[i] ?? Number.NaN)) <= 0.2);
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

async function runCase(c: Case, run: number): Promise<Outcome> {
	const h = await harness(local);
	try {
		await h.workflows.take(h.message(1, c.message));
		await settle(h);
		await h.sweep();
		await settle(h);
		const stored = storedKgs(h);
		const questions = questionCount(h);
		const replies = h.sent.map((item) => item.text ?? "");
		const why: string[] = [];
		const asked = questions > 0;
		const storeOrAsk = stored.length === 0 && c.expect.stores.length > 0 && asked;
		if (!sameKgs(stored, c.expect.stores) && !storeOrAsk) why.push(`stored ${JSON.stringify(stored)}, expected ${JSON.stringify(c.expect.stores)}`);
		if (c.expect.question === "forbidden" && asked) why.push("asked a question");
		if (c.expect.question === "required" && !asked) why.push("no question");
		if (replies.some((text) => text === CONFIG.intake.readFailedText || text === CONFIG.intake.stillUnsureText)) why.push("read failed");
		return { id: c.id, run, stored, questions, asked, replies, pass: why.length === 0, why };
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
