/**
 * The reading workflow (architecture, section 4; ADR 7). It reads one message: code's draft and the local model's check go
 * through the judge, and the result is split into parts, each one a task of its own, or a question with the two likeliest
 * readings as buttons. Your answer picks one, or a comment is read once more. A message the model cannot read is reported.
 */
import { CONFIG } from "../config.ts";
import { buildContext, type Moment } from "../context/builder.ts";
import type { Kind, Move, PhaseContext, TaskRef } from "../core/runtime/types.ts";
import { type DraftWeight, isWeightTrendAsk } from "../intake/draft.ts";
import { judge, type Overrule, type Part, type Verdict } from "../intake/judge.ts";
import { READING, type ModelReading } from "../intake/reading-schema.ts";
import { lastReading, recordDecision } from "../store/decisions.ts";
import type { Bound } from "./bound.ts";
import { type Kinds, localStep, type Message, say, startTask, type WorkflowDeps } from "./deps.ts";
import { READING_GOAL, READING_RULES } from "./prompts.ts";

export interface ReadingInput extends Message {
	text: string;
	drafts: DraftWeight[];
	bound?: Bound;
}

/** What a question keeps for its answer: the labels that were offered, and the reading behind each one. */
interface Pending {
	labels: string[];
	readings: Part[][];
}

/** The text code's draft says the model should check, in the words of the context. */
function draftLines(drafts: readonly DraftWeight[]): string {
	if (drafts.length === 0) return "Code read no weight in this message.";
	return ["Code's draft of this message:", ...drafts.map((draft) => `- weight ${draft.value} ${draft.unit} (from "${draft.text}")`)].join("\n");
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
		needs: draftLines(input.drafts),
		lessons: [],
		message: input.text,
		...(question === undefined ? {} : { question }),
		goal: READING_GOAL,
	});
	return (await localStep(deps, task, moment === "start" ? "read" : "after", built, READING)) as ModelReading | undefined;
}

/** The kind a part becomes, and its input. A weight is a weight task; a question about the weight's trend is a trend task; any
 * other part is a part task. */
function partTask(kinds: Omit<Kinds, "reading">, input: ReadingInput, part: Part): { kind: Kind; taskInput: unknown } {
	const message = { chatId: input.chatId, messageId: input.messageId };
	const bound = input.bound === undefined ? {} : { bound: input.bound };
	if (part.kind === "weight" && part.value !== undefined && part.unit !== undefined) {
		return { kind: kinds.weight, taskInput: { ...message, value: part.value, unit: part.unit, text: part.text, ...bound } };
	}
	if (part.kind === "question or request" && isWeightTrendAsk(part.text)) {
		return { kind: kinds.trend, taskInput: { ...message, text: part.text, ...bound } };
	}
	return { kind: kinds.part, taskInput: { ...message, part, ...bound } };
}

/** Starts one task per part, each one replying to the message the parts came from. */
async function startParts(deps: WorkflowDeps, kinds: Omit<Kinds, "reading">, input: ReadingInput, parts: readonly Part[]): Promise<void> {
	for (const part of parts) {
		const { kind, taskInput } = partTask(kinds, input, part);
		await startTask(deps, kind, taskInput, { message: input, role: "origin" });
	}
}

/** Records one reading decision, and each overrule, so the reading can be checked later. */
function logDecision(deps: WorkflowDeps, task: TaskRef, detail: unknown, overrules: readonly Overrule[] = []): void {
	const at = deps.now().toISOString();
	recordDecision(deps.db, { kind: "reading", task: String(task), detail, at });
	for (const overrule of overrules) recordDecision(deps.db, { kind: "overrule", task: String(task), detail: overrule, at });
}

/**
 * Acts on the judge's verdict: starts the parts, or asks. `mayAsk` is false after a comment: a comment that is still unclear
 * ends the reading, since a second question would be a loop.
 */
async function decide(
	deps: WorkflowDeps,
	kinds: Omit<Kinds, "reading">,
	task: TaskRef,
	input: ReadingInput,
	model: ModelReading,
	mayAsk: boolean,
): Promise<Move> {
	const verdict: Verdict = judge(input.drafts, model, CONFIG.intake.choices);
	if (verdict.status === "split") {
		logDecision(deps, task, { status: "split", parts: verdict.parts }, verdict.overrules);
		await startParts(deps, kinds, input, verdict.parts);
		return { move: "finish", result: "split" };
	}
	if (verdict.status === "ask" && mayAsk) {
		const pending: Pending = { labels: verdict.labels, readings: verdict.readings };
		logDecision(deps, task, { status: "ask", ...pending });
		const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * 60_000;
		return { move: "ask", question: CONFIG.intake.unsureText, deadline, to: "after", choices: verdict.labels };
	}
	const reason = verdict.status === "failed" ? verdict.reason : "still unsure after a comment";
	logDecision(deps, task, { status: "failed", reason });
	const text = verdict.status === "failed" ? CONFIG.intake.readFailedText : CONFIG.intake.stillUnsureText;
	await say(deps, task, input, text);
	return { move: "finish", result: "failed" };
}

/** The first phase: code's draft and the model's check, judged. */
async function readPhase(deps: WorkflowDeps, kinds: Omit<Kinds, "reading">, context: PhaseContext): Promise<Move> {
	const input = context.input as ReadingInput;
	const model = await readOnce(deps, context.task, input, "start");
	if (model === undefined) {
		logDecision(deps, context.task, { status: "failed", reason: "the model gave no reading" });
		await say(deps, context.task, input, CONFIG.intake.readFailedText);
		return { move: "finish", result: "failed" };
	}
	return decide(deps, kinds, context.task, input, model, true);
}

/** The phase after a question: a button picks its reading; a comment is read once more, as the answer. */
async function afterPhase(deps: WorkflowDeps, kinds: Omit<Kinds, "reading">, context: PhaseContext): Promise<Move> {
	const input = context.input as ReadingInput;
	if (context.answer === undefined) {
		logDecision(deps, context.task, { status: "expired" });
		await say(deps, context.task, input, CONFIG.intake.expiredText);
		return { move: "finish", result: "expired" };
	}
	const pending = lastReading(deps.db, String(context.task)) as { labels?: string[]; readings?: Part[][] } | undefined;
	const index = pending?.labels?.indexOf(context.answer) ?? -1;
	const parts = pending?.readings?.[index];
	if (parts !== undefined && index >= 0) {
		logDecision(deps, context.task, { status: "chosen", label: context.answer });
		await startParts(deps, kinds, input, parts);
		return { move: "finish", result: "chosen" };
	}
	const model = await readOnce(deps, context.task, input, "resume", { text: CONFIG.intake.unsureText, answer: context.answer });
	if (model === undefined) {
		logDecision(deps, context.task, { status: "failed", reason: "the model gave no reading for the comment" });
		await say(deps, context.task, input, CONFIG.intake.readFailedText);
		return { move: "finish", result: "failed" };
	}
	return decide(deps, kinds, context.task, input, model, false);
}

export function readingKind(deps: WorkflowDeps, kinds: Omit<Kinds, "reading">): Kind {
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
