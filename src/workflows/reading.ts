/**
 * The reading workflow (architecture, section 4; ADR 35). A message is read by the router: one local call that splits it into parts,
 * each with the workflow it belongs to. Code acts on the parts in one phase: each weight part starts a weight reader (one task per
 * part); a weight trend question starts the trend answer; an answer goes to the open question; every other part is said in one
 * reply. A message the router is not sure of is asked with its two likeliest splits as buttons, and a typed comment is routed again.
 * A message gets a reaction when it is read, and another when it is done (success) or failed.
 */
import { CONFIG } from "../config.ts";
import { buildContext, type Moment } from "../context/builder.ts";
import type { Effects } from "../core/effects.ts";
import type { Kind, Move, PhaseContext, TaskRef } from "../core/runtime/types.ts";
import { type Part, ROUTE, type Route } from "../intake/reading-schema.ts";
import { verdictOf, wordsOf } from "../intake/route.ts";
import { lastReading, recordDecision } from "../store/decisions.ts";
import { type OpenQuestion, openQuestionOf, questionsAsked } from "../store/questions.ts";
import { historyLines, recentHistory } from "../store/history.ts";
import type { ReaderInput } from "../ops/weight-reader.ts";
import type { FoodInput } from "../ops/food-reader.ts";
import type { TrainingInput } from "../ops/training-context.ts";
import type { TrendInput } from "./trend.ts";
import type { Bound } from "./bound.ts";
import { localStep, type Message, type WorkflowDeps } from "./deps.ts";
import { effectsFor } from "./effects.ts";
import { partText } from "./part.ts";
import { ROUTE_GOAL, ROUTE_RULES } from "./prompts.ts";
import { isWeightTrendAsk } from "../intake/draft.ts";

export interface ReadingInput extends Message {
	text: string;
	bound?: Bound;
	/** When you sent the message, as an ISO string. A task started before ticket 39 has none. */
	sentAt?: string;
}

/** What a question keeps for its answer: the labels that were offered, and the split behind each one. */
interface Pending {
	labels: string[];
	readings: Part[][];
}

/** The kinds a reading starts: the trend answer, the weight reader, the food plan and the training plan. */
export interface ReadingKinds {
	trend: Kind;
	reader: Kind;
	food: Kind;
	training: Kind;
}

/** What a phase of a reading works with: the workflow, the task, its message, and the effects of this phase (ticket 41). */
interface Run {
	deps: WorkflowDeps;
	kinds: ReadingKinds;
	task: TaskRef;
	input: ReadingInput;
	effects: Effects;
	/** Your typed comment on the router's question, when this phase reads one. The message stays the one you first sent. */
	comment?: string;
}

function runOf(deps: WorkflowDeps, kinds: ReadingKinds, context: PhaseContext, step: string): Run {
	const task = context.task;
	return { deps, kinds, task, input: context.input as ReadingInput, effects: effectsFor(deps, task, step) };
}

/** The router's context: the chat's recent messages, and the question open in the chat (with its choices), if there is one. */
function needsOf(deps: WorkflowDeps, input: ReadingInput, open: OpenQuestion | undefined, comment?: string): string {
	const now = deps.now();
	const entries = recentHistory(deps.db, input.chatId, { before: input.messageId, now });
	const history = entries.length === 0 ? ["(none)"] : historyLines(entries, now);
	const lines = ["Recent messages in this chat, oldest first:", ...history];
	if (open === undefined) {
		lines.push("No question is open.");
	} else {
		lines.push(`Open question: ${open.question}`);
		if (open.choices.length > 0) lines.push(`Its choices: ${open.choices.join("; ")}`);
	}
	if (comment !== undefined) lines.push(`You were not sure how to read this message, and asked. The person's comment: ${comment}`);
	return lines.join("\n");
}

/** One model call that routes the message. Undefined when the call failed or was refused. */
async function routeOnce(deps: WorkflowDeps, task: TaskRef, input: ReadingInput, moment: Moment, comment?: string): Promise<Route | undefined> {
	const built = buildContext({
		moment,
		rules: ROUTE_RULES,
		tools: "No tools.",
		needs: needsOf(deps, input, openQuestionOf(deps.db, input.chatId), comment),
		lessons: [],
		message: input.text,
		goal: ROUTE_GOAL,
	});
	return (await localStep(deps, task, moment === "start" ? "read" : "after", built, ROUTE)) as Route | undefined;
}

/**
 * A weight reader's input: the words of its part (or the whole message), and the whole message. A comment on the router's question
 * goes with the words: it is yours, and it may say what the number is.
 */
function weightInput(run: Run, part: Part): ReaderInput {
	const { input, deps, comment } = run;
	const words = wordsOf(input.text, part.text);
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: comment === undefined ? words : `${words}\n${comment}`,
		message: input.text,
		sentAt: input.sentAt ?? deps.now().toISOString(),
		rule: "read",
	};
}

/**
 * A food part's input: the words of the part (or the whole message), and the whole message. A comment on the router's question goes
 * with the words, as it does for a weight (ticket 16, round 2b).
 */
function foodInput(run: Run, part: Part): FoodInput {
	const { input, deps, comment } = run;
	const words = wordsOf(input.text, part.text);
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: comment === undefined ? words : `${words}\n${comment}`,
		message: input.text,
		sentAt: input.sentAt ?? deps.now().toISOString(),
		rule: comment === undefined ? "read" : "comment",
	};
}

/** A training part's input: the words of the part (or the whole message), and the whole message. A comment goes with the words. */
function trainingInput(run: Run, part: Part): TrainingInput {
	const { input, deps, comment } = run;
	const words = wordsOf(input.text, part.text);
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: comment === undefined ? words : `${words}\n${comment}`,
		message: input.text,
		sentAt: input.sentAt ?? deps.now().toISOString(),
		rule: comment === undefined ? "read" : "comment",
	};
}

/** A trend question's input: its own words, with the message's bound. */
function trendInput(input: ReadingInput, part: Part): TrendInput {
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: part.text,
		...(input.bound === undefined ? {} : { bound: input.bound }),
		...(input.sentAt === undefined ? {} : { sentAt: input.sentAt }),
	} as TrendInput;
}

/** Logs one reading decision, so the reading can be checked later. */
function logDecision(deps: WorkflowDeps, task: TaskRef, detail: unknown): void {
	recordDecision(deps.db, { kind: "reading", task: String(task), detail, at: deps.now().toISOString() });
}

/** Says why a message failed, and marks the message as failed. */
async function failWith(run: Run, text: string): Promise<Move> {
	await run.effects.reply(run.input, text);
	await run.effects.react(run.input, CONFIG.telegram.reactions.failure);
	return { move: "finish", result: "failed" };
}

/** A question: its splits are the buttons, and the question waits for an answer up to the deadline. */
function askMove(deps: WorkflowDeps, labels: string[]): Move {
	const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * 60_000;
	return { move: "ask", question: CONFIG.intake.unsureText, deadline, to: "after", choices: labels };
}

/**
 * Starts a part's workflow, or returns the line that says it. A weight starts its reader, which stores it and replies on its own; a
 * trend question starts its answer. An answer returns nothing here: it goes to the open question after the other parts.
 */
async function startOrSay(run: Run, part: Part): Promise<string | undefined> {
	const { deps, effects, input, kinds, task } = run;
	deps.log.write({ level: "info", component: "intake", task: String(task), code: `routed.${part.kind.replaceAll(" ", "_")}` });
	if (part.kind === "weight") {
		await effects.startTask(kinds.reader, weightInput(run, part), { message: input, role: "origin", at: input.sentAt });
		return undefined;
	}
	if (part.kind === "food") {
		await effects.startTask(kinds.food, foodInput(run, part), { message: input, role: "origin", at: input.sentAt });
		return undefined;
	}
	if (part.kind === "training") {
		await effects.startTask(kinds.training, trainingInput(run, part), { message: input, role: "origin", at: input.sentAt });
		return undefined;
	}
	if (part.kind === "answer") return undefined;
	if (part.kind === "question or request" && isWeightTrendAsk(part.text)) {
		await effects.startTask(kinds.trend, trendInput(input, part), { message: input, role: "origin", at: input.sentAt });
		return undefined;
	}
	return partText(part);
}

/** Gives the message to the open question as its answer. Its line says whether it was delivered. */
async function answerOpen(run: Run): Promise<{ line: string; failed: boolean }> {
	const { deps, input } = run;
	const open = openQuestionOf(deps.db, input.chatId);
	const outcome = open === undefined ? "refused" : await deps.runtime().answer(Number(open.task), open.id, input.text);
	return outcome === "delivered" ? { line: CONFIG.telegram.noteText, failed: false } : { line: CONFIG.telegram.noAnswerText, failed: true };
}

/**
 * Acts on the parts of a reading in one phase. Each weight starts its own reader, a trend question starts its answer, and every other
 * part is said in one reply, one line each. An answer goes to the open question last, so the reply can say what happened.
 */
async function actOn(run: Run, parts: readonly Part[]): Promise<Move> {
	const { effects, input } = run;
	const lines: string[] = [];
	for (const part of parts) {
		const line = await startOrSay(run, part);
		if (line !== undefined) lines.push(line);
	}
	let failed = false;
	if (parts.some((part) => part.kind === "answer")) {
		const answer = await answerOpen(run);
		lines.push(answer.line);
		failed = answer.failed;
	}
	const unique = [...new Set(lines)];
	if (unique.length > 0) {
		await effects.reply(input, unique.join("\n"));
		await effects.react(input, failed ? CONFIG.telegram.reactions.failure : CONFIG.telegram.reactions.success);
	}
	return { move: "finish", result: failed ? "failed" : "split" };
}

/** Acts on the router's verdict. `first` is true on a first reading. After a comment, an unsure answer is a failure, not a question. */
async function decide(run: Run, route: Route, first: boolean): Promise<Move> {
	const { deps, task, input } = run;
	const verdict = verdictOf(route, openQuestionOf(deps.db, input.chatId) !== undefined, input.text);
	if (verdict.status === "split") {
		logDecision(deps, task, { status: "split", parts: verdict.parts });
		return actOn(run, verdict.parts);
	}
	if (verdict.status === "ask" && first) {
		const pending: Pending = { labels: verdict.labels, readings: verdict.readings };
		logDecision(deps, task, { status: "ask", ...pending });
		deps.log.write({ level: "info", component: "intake", task: String(task), code: "routed.unsure" });
		return askMove(deps, verdict.labels);
	}
	const reason = verdict.status === "failed" ? verdict.reason : "still unsure after a comment";
	logDecision(deps, task, { status: "failed", reason });
	return failWith(run, verdict.status === "failed" ? CONFIG.intake.readFailedText : CONFIG.intake.stillUnsureText);
}

/** The first phase: the router reads the message, and its verdict is acted on. */
async function readPhase(deps: WorkflowDeps, kinds: ReadingKinds, context: PhaseContext): Promise<Move> {
	const run = runOf(deps, kinds, context, "read");
	const route = await routeOnce(deps, run.task, run.input, "start");
	if (route === undefined) {
		logDecision(deps, run.task, { status: "failed", reason: "the router gave no answer" });
		return failWith(run, CONFIG.intake.readFailedText);
	}
	return decide(run, route, true);
}

/**
 * The phase after a question: a button picks its split. Any other typed text is a comment, and is routed again as the message: the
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
	const index = pending?.labels?.indexOf(context.answer) ?? -1;
	const readings = pending?.readings?.[index];
	if (index >= 0 && readings !== undefined) {
		logDecision(deps, task, { status: "chosen", label: context.answer });
		return actOn(run, readings);
	}
	// The comment is read with the message it is about: the router and the readers still see the message you first sent.
	const comment: Run = { ...run, comment: context.answer };
	const route = await routeOnce(deps, task, input, "resume", context.answer);
	if (route === undefined) {
		logDecision(deps, task, { status: "failed", reason: "the router gave no answer for the comment" });
		return failWith(run, CONFIG.intake.readFailedText);
	}
	return decide(comment, route, false);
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
