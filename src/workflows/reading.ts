/**
 * The reading workflow (architecture, section 4; ADR 7). It reads one message: code's draft and the local model's check go
 * through the judge. A split is acted on in one phase: a body weight is stored, and every other part is said in one reply. A
 * weight is checked by the model first, since a lift or a load can read as a weight. On a first reading, when code is sure which
 * weight is yours, the model's reading of the weights is set aside (see judge.ts). One that is not a body weight is asked about
 * with the other parts, or said so when it is alone. A question with two readings is asked with buttons, and your answer
 * picks one. A message the model cannot read is reported. A message gets a reaction when it is read, and another when it is
 * done (success) or failed.
 */
import { CONFIG } from "../config.ts";
import { buildContext, type Moment } from "../context/builder.ts";
import type { Effects } from "../core/effects.ts";
import type { Kind, Move, PhaseContext, TaskRef } from "../core/runtime/types.ts";
import { isClearWeight } from "../intake/clear-weight.ts";
import { type DraftWeight, isWeightTrendAsk } from "../intake/draft.ts";
import { judge, type Overrule, type Part, type Verdict } from "../intake/judge.ts";
import { type ScoredDraft, scoreDrafts } from "../intake/score.ts";
import { type CheckVerdict, type ModelReading, READING, type Unit } from "../intake/reading-schema.ts";
import { lastReading, recordDecision } from "../store/decisions.ts";
import { questionsAsked } from "../store/questions.ts";
import type { Bound } from "./bound.ts";
import { bodyCheck } from "./body-check.ts";
import { localStep, type Message, type WorkflowDeps } from "./deps.ts";
import { effectsFor } from "./effects.ts";
import { partText } from "./part.ts";
import { READING_GOAL, READING_RULES } from "./prompts.ts";
import { fill, formatKg } from "./text.ts";
import { kgOf } from "./weight.ts";

export interface ReadingInput extends Message {
	text: string;
	drafts: DraftWeight[];
	bound?: Bound;
	/** When you sent the message, as an ISO string. A task started before ticket 39 has none. */
	sentAt?: string;
}

/** What a question keeps for its answer: the labels that were offered, the reading behind each one, and whether it asks yes or no. */
interface Pending {
	labels: string[];
	readings: Part[][];
	yesNo?: boolean;
}

/** The kinds a reading starts: the trend answer and the weight plan. */
export interface ReadingKinds {
	trend: Kind;
	weight: Kind;
}

/** What a phase of a reading works with: the workflow, the task, its message, and the effects of this phase (ticket 41). */
interface Run {
	deps: WorkflowDeps;
	kinds: ReadingKinds;
	task: TaskRef;
	input: ReadingInput;
	effects: Effects;
}

function runOf(deps: WorkflowDeps, kinds: ReadingKinds, context: PhaseContext, step: string): Run {
	const task = context.task;
	return { deps, kinds, task, input: context.input as ReadingInput, effects: effectsFor(deps, task, step) };
}

/** A weight part with its value and unit. The judge only lets these through. */
type WeightPart = Part & { value: number; unit: Unit };

function isWeight(part: Part): part is WeightPart {
	return part.kind === "weight" && part.value !== undefined && part.unit !== undefined;
}

/** Code's scores of the weights in a message. Only the candidates are checked and asked about. */
function scoredOf(input: ReadingInput): ScoredDraft[] {
	return scoreDrafts(input.text, input.drafts, CONFIG.intake.words, CONFIG.intake.score);
}

/** The weights the judge takes: code's candidates, the ones that score as the person's own weight. */
function candidatesOf(input: ReadingInput): DraftWeight[] {
	return scoredOf(input).filter((draft) => draft.candidate);
}

/** The weights code scored as not the person's own: an object such as a lift, or someone else's weight. */
function notCandidatesOf(input: ReadingInput): DraftWeight[] {
	return scoredOf(input).filter((draft) => !draft.candidate);
}

/** Code's check of the weights, in the words of the context: each number, its score, and the words that scored. */
function draftLines(scored: readonly ScoredDraft[]): string {
	if (scored.length === 0) return "Code read no weight in this message.";
	const lines = scored.map((draft) => {
		const verdict = draft.candidate ? "a weight of the person's own, to check" : "not a weight of the person's own";
		const words = draft.matched.length > 0 ? `words: ${draft.matched.join(", ")}` : "no words about it";
		return `- weight ${draft.value} ${draft.unit} (from "${draft.text}"): score ${draft.score}, ${verdict} (${words})`;
	});
	return ["Code's check of the weights in this message:", ...lines].join("\n");
}

/** One model call that checks the message. Undefined when the call failed or was refused. */
async function readOnce(
	deps: WorkflowDeps,
	task: TaskRef,
	input: ReadingInput,
	moment: Moment,
	question?: { text: string; answer: string },
): Promise<ModelReading | undefined> {
	const built = buildContext({
		moment,
		rules: READING_RULES,
		tools: "No tools.",
		needs: draftLines(scoredOf(input)),
		lessons: [],
		message: input.text,
		...(question === undefined ? {} : { question }),
		goal: READING_GOAL,
	});
	return (await localStep(deps, task, moment === "start" ? "read" : "after", built, READING)) as ModelReading | undefined;
}

/** A weight plan's input: the weight the reading found, with the message's bound. */
function weightInput(input: ReadingInput, part: WeightPart): unknown {
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		value: part.value,
		unit: part.unit,
		...(input.bound === undefined ? {} : { bound: input.bound }),
		...(input.sentAt === undefined ? {} : { sentAt: input.sentAt }),
	};
}

/** A trend question's input: its own words, with the message's bound. */
function trendInput(input: ReadingInput, part: Part): unknown {
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: part.text,
		...(input.bound === undefined ? {} : { bound: input.bound }),
		...(input.sentAt === undefined ? {} : { sentAt: input.sentAt }),
	};
}

/** Logs one reading decision, and each overrule, so the reading can be checked later. */
function logDecision(deps: WorkflowDeps, task: TaskRef, detail: unknown, overrules: readonly Overrule[] = []): void {
	const at = deps.now().toISOString();
	recordDecision(deps.db, { kind: "reading", task: String(task), detail, at });
	for (const overrule of overrules) recordDecision(deps.db, { kind: "overrule", task: String(task), detail: overrule, at });
}

/** Says why a message failed, and marks the message as failed. */
async function failWith(run: Run, text: string): Promise<Move> {
	await run.effects.reply(run.input, text);
	await run.effects.react(run.input, CONFIG.telegram.reactions.failure);
	return { move: "finish", result: "failed" };
}

/** A question: its readings are the buttons, and the question waits for an answer up to the deadline. */
function askMove(deps: WorkflowDeps, labels: string[], question = CONFIG.intake.unsureText): Move {
	const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * 60_000;
	return { move: "ask", question, deadline, to: "after", choices: labels };
}

/**
 * Acts on the parts of a reading in one phase. A body weight starts its own plan, which stores it and replies on its own. A trend
 * question starts its own answer, which replies on its own. Every other part is said in one reply, one line each.
 */
async function actOn(run: Run, parts: readonly Part[]): Promise<Move> {
	const { effects, input, kinds } = run;
	const lines: string[] = [];
	for (const part of parts) {
		if (isWeight(part)) {
			await effects.startTask(kinds.weight, weightInput(input, part), { message: input, role: "origin", at: input.sentAt });
		} else if (part.kind === "question or request" && isWeightTrendAsk(part.text)) {
			await effects.startTask(kinds.trend, trendInput(input, part), { message: input, role: "origin", at: input.sentAt });
		} else {
			lines.push(partText(part));
		}
	}
	const unique = [...new Set(lines)];
	if (unique.length > 0) {
		await effects.reply(input, unique.join("\n"));
		await effects.react(input, CONFIG.telegram.reactions.success);
	}
	return { move: "finish", result: "split" };
}

/**
 * A weight that is not clear, or that the check did not call a body weight, is asked about. Each reading keeps the other parts, so
 * a choice never drops them: one logs the weight with them, the other logs them without it. A typed yes or no picks the same way.
 */
function askWeight(deps: WorkflowDeps, task: TaskRef, weight: WeightPart, parts: readonly Part[], verdict: CheckVerdict, overrules: readonly Overrule[]): Move {
	const rest = parts.filter((part) => part !== weight);
	const labels = [fill(CONFIG.weight.askWeightLabel, { kg: formatKg(kgOf(weight.value, weight.unit)) }), CONFIG.weight.askOtherLabel];
	const pending: Pending = { labels, readings: [[weight, ...rest], rest], yesNo: true };
	logDecision(deps, task, { status: "ask", verdict, ...pending }, overrules);
	return askMove(deps, labels, CONFIG.weight.askText);
}

/** The verdict for two weights in one message, from the judge. */
type TwoWeights = Extract<Verdict, { status: "two weights" }>;

/**
 * Two weights in one message: which one is your body weight. Each button stores its weight with the other parts, so nothing is
 * logged until you choose one. A typed answer is read again, as with any question.
 */
function askWhichWeight(deps: WorkflowDeps, task: TaskRef, verdict: TwoWeights): Move {
	const weights = verdict.weights.filter(isWeight);
	const labels = weights.map((weight) => fill(CONFIG.weight.chooseLabel, { kg: formatKg(kgOf(weight.value, weight.unit)) }));
	const pending: Pending = { labels, readings: weights.map((weight) => [weight, ...verdict.rest]) };
	logDecision(deps, task, { status: "ask", ...pending }, verdict.overrules);
	return askMove(deps, labels, CONFIG.weight.chooseText);
}

/** The weight is not logged, and the reply says so. Used when the person chooses "not a weight" for a weight alone. */
async function notLogged(run: Run): Promise<Move> {
	await run.effects.reply(run.input, CONFIG.weight.notBodyWeightText);
	await run.effects.react(run.input, CONFIG.telegram.reactions.success);
	return { move: "finish", result: "not body weight" };
}

/**
 * A split: a first reading checks any weight before it is stored. A weight is stored only when the code rule says it is clear and
 * the check says it is the person's own body weight. A comment's reading is never stored as a weight: a weight in it is asked about.
 */
async function splitMove(run: Run, parts: readonly Part[], overrules: readonly Overrule[], checked: boolean): Promise<Move> {
	const { deps, task, input } = run;
	const weight = parts.find(isWeight);
	if (!checked && weight !== undefined) return askWeight(deps, task, weight, parts, "unsure", overrules);
	if (checked && weight !== undefined) {
		const verdict = await bodyCheck(deps, task, input, weight.value, weight.unit);
		if (verdict === undefined) {
			logDecision(deps, task, { status: "failed", reason: "the body check gave no answer" });
			return failWith(run, CONFIG.intake.readFailedText);
		}
		const clear = isClearWeight(input.text, input.drafts, CONFIG.weight.clearWords);
		if (!clear || verdict !== "body") return askWeight(deps, task, weight, parts, verdict, overrules);
	}
	const scores = scoredOf(input).map(({ value, unit, score, candidate }) => ({ value, unit, score, candidate }));
	logDecision(deps, task, { status: "split", parts, scores }, overrules);
	return actOn(run, parts);
}

/** Acts on the judge's verdict. `checked` is true on a first reading. After a comment it is false: the comment is the answer. */
async function decide(run: Run, model: ModelReading, checked: boolean): Promise<Move> {
	const { deps, task, input } = run;
	// After a comment, your comment's reading decides, so code's choice of weight only holds on a first reading.
	const others = checked ? notCandidatesOf(input) : [];
	const verdict: Verdict = judge(candidatesOf(input), model, CONFIG.intake.choices, others);
	if (verdict.status === "split") return splitMove(run, verdict.parts, verdict.overrules, checked);
	if (verdict.status === "two weights") return askWhichWeight(deps, task, verdict);
	if (verdict.status === "ask" && checked) {
		const pending: Pending = { labels: verdict.labels, readings: verdict.readings };
		logDecision(deps, task, { status: "ask", ...pending });
		return askMove(deps, verdict.labels);
	}
	const reason = verdict.status === "failed" ? verdict.reason : "still unsure after a comment";
	logDecision(deps, task, { status: "failed", reason });
	return failWith(run, verdict.status === "failed" ? CONFIG.intake.readFailedText : CONFIG.intake.stillUnsureText);
}

/** The first phase: code's draft and the model's check, judged. */
async function readPhase(deps: WorkflowDeps, kinds: ReadingKinds, context: PhaseContext): Promise<Move> {
	const run = runOf(deps, kinds, context, "read");
	const model = await readOnce(deps, run.task, run.input, "start");
	if (model === undefined) {
		logDecision(deps, run.task, { status: "failed", reason: "the model gave no reading" });
		return failWith(run, CONFIG.intake.readFailedText);
	}
	return decide(run, model, true);
}

/**
 * The reading a typed answer picks: the label of a button, or for a weight question "yes" and "no". Undefined for a comment, which
 * is read again.
 */
function choiceIndex(answer: string, pending: Pending | undefined): number | undefined {
	const exact = pending?.labels?.indexOf(answer) ?? -1;
	if (exact >= 0) return exact;
	if (pending?.yesNo !== true) return undefined;
	const word = answer.trim().toLowerCase().replace(/[.!?]+$/, "");
	if (CONFIG.weight.answerYes.includes(word)) return 0;
	if (CONFIG.weight.answerNo.includes(word)) return 1;
	return undefined;
}

/**
 * The phase after a question: a button or a typed yes or no picks its reading; a comment is read once more, as the answer. The
 * phase can run once per question, so its effects are keyed by the number of questions asked: "after.1", "after.2".
 */
async function afterPhase(deps: WorkflowDeps, kinds: ReadingKinds, context: PhaseContext): Promise<Move> {
	const run = runOf(deps, kinds, context, `after.${questionsAsked(deps.db, context.task)}`);
	const { task, input } = run;
	if (context.answer === undefined) {
		logDecision(deps, task, { status: "expired" });
		return failWith(run, CONFIG.intake.expiredText);
	}
	const pending = lastReading(deps.db, String(task)) as Pending | undefined;
	const index = choiceIndex(context.answer, pending);
	const parts = index === undefined ? undefined : pending?.readings?.[index];
	if (parts !== undefined && index !== undefined) {
		logDecision(deps, task, { status: "chosen", label: context.answer });
		if (parts.length === 0) return notLogged(run);
		return actOn(run, parts);
	}
	const model = await readOnce(deps, task, input, "resume", { text: CONFIG.intake.unsureText, answer: context.answer });
	if (model === undefined) {
		logDecision(deps, task, { status: "failed", reason: "the model gave no reading for the comment" });
		return failWith(run, CONFIG.intake.readFailedText);
	}
	return decide(run, model, false);
}

export function readingKind(deps: WorkflowDeps, kinds: ReadingKinds): Kind {
	return {
		name: "reading",
		version: 1,
		first: "read",
		phases: {
			read: (context) => readPhase(deps, kinds, context),
			after: (context) => afterPhase(deps, kinds, context),
		},
	};
}
