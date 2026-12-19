/**
 * The weight reader (ticket 50): the ops of plan `weight@2`. A message about your weight is read by the local model as a list of
 * actions, each checked by code (intake/weight-check.ts), and the checked ones are written through the effects. Then one reply says
 * what was done, and asks what it could not check. The model sees your recent weights, numbered, and the recent messages; it never
 * sees a record number that code did not show it.
 */
import { CONFIG } from "../config.ts";
import { buildContext } from "../context/builder.ts";
import { dayWord } from "../core/day.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { Kind } from "../core/runtime/types.ts";
import { draftOf } from "../intake/draft.ts";
import { readingInput } from "../intake/reading-input.ts";
import { type ScoredDraft, scoreDrafts } from "../intake/score.ts";
import { type Ask, choicesOf } from "../intake/weight-answer.ts";
import { type CheckFacts, type Checked, checkActions } from "../intake/weight-check.ts";
import { WEIGHT_ACTIONS, type ModelAction, type ModelActions } from "../intake/weight-schema.ts";
import { ageText, historyLines, recentHistory } from "../store/history.ts";
import { tasksOfMessage } from "../store/origins.ts";
import { stepOutputs } from "../store/step-results.ts";
import { kindOfTask } from "../store/tasks.ts";
import { recentWeights, removedBy, weightRowOf } from "../store/weights.ts";
import { localStep, type WorkflowDeps } from "../workflows/deps.ts";
import { formatKg } from "../workflows/text.ts";
import { kgOf } from "../workflows/weight.ts";
import { weightAnswerOp } from "./weight-answer.ts";
import { READER_GOAL, READER_RULES } from "./weight-reader-prompts.ts";
import { type Saved, askTextOf, lineOf, writeAll } from "./weight-writes.ts";

/** The input the plan `weight@2` starts with. `replyTo` is the message you replied to, when you did. */
export interface ReaderInput {
	chatId: number;
	messageId: number;
	text: string;
	message: string;
	sentAt: string;
	replyTo?: number;
	rule: "command" | "reply" | "read" | "comment";
	/** The question the assistant asked you, when your comment on it is this message: the reader reads the comment with it. */
	asked?: string;
}

/** A weight shown to the model: its number in the list, its row's task, its kilograms, and its time. */
export interface Shown {
	number: number;
	rowTask: string;
	kg: number;
	at: string;
}

/** The current weight of a chain: the row of `task`, followed to the task that replaced it. Undefined when the weight was removed. */
export interface Current {
	kg: number;
	at: string;
	rowTask: string;
}

/** The kinds whose tasks hold a weight, so a reply to one of their messages is a reply about a weight. */
const WEIGHT_TASKS = new Set(["weight@1", "weight@2", "weight-amend@1"]);

/**
 * The current weight from a task. A row nobody superseded is current. A row a task superseded is followed to that task. A task with
 * no row was either a removal (undefined), or a change that wrote nothing: then the chain is what that task found when it ran.
 */
export function currentOf(deps: WorkflowDeps, task: string): Current | undefined {
	const seen = new Set<string>();
	let at = task;
	// A chain only points to newer tasks, so it ends. The set is a guard against a broken store, which would loop.
	while (!seen.has(at)) {
		seen.add(at);
		const row = weightRowOf(deps.db, at);
		if (row !== undefined) {
			if (row.supersededBy === undefined) return { kg: row.kg, at: row.at, rowTask: at };
			at = row.supersededBy;
			continue;
		}
		if (removedBy(deps.db, at)) return undefined;
		const found: Record<string, unknown> | undefined = stepOutputs(deps.db, at).find;
		if (typeof found?.rowTask !== "string" || found.rowTask === "none") return undefined;
		at = found.rowTask;
	}
	return undefined;
}

/** The message you replied to, as a weight: its current weight, that a removal took, or not a weight at all. */
type Replied = { kind: "current"; current: Current } | { kind: "removed" } | { kind: "other" };

function repliedOf(deps: WorkflowDeps, input: ReaderInput): Replied | undefined {
	if (input.replyTo === undefined) return undefined;
	const task = tasksOfMessage(deps.db, input.chatId, input.replyTo).find((found) => WEIGHT_TASKS.has(kindOfTask(deps.db, found) ?? ""));
	if (task === undefined) return { kind: "other" };
	const current = currentOf(deps, task);
	return current === undefined ? { kind: "removed" } : { kind: "current", current };
}

function op(fields: Omit<Op, "effects"> & { effects?: readonly string[] }): Op {
	return { effects: [], ...fields };
}

/** The hour and minute of a time, in the zone (undefined reads the Mac's). */
function clockOf(iso: string, zone: string | undefined): string {
	return new Intl.DateTimeFormat(CONFIG.time.locale, { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

/** The first line of the hints block, which the context has only when code drafted a weight. */
export const HINTS_HEADER = "Code's notes on the weights in the words:";

/** One line per code's hint: the number, its unit, and whether code reads it as the person's own weight. */
function hintLines(scored: readonly ScoredDraft[]): string {
	const lines = scored.map((draft) => {
		const verdict = draft.candidate ? "reads as the person's own weight" : "reads as not the person's own weight";
		const words = draft.matched.length > 0 ? `words: ${draft.matched.join(", ")}` : "no words about it";
		return `- ${draft.value} ${draft.unit} (from "${draft.text}"): ${verdict} (${words})`;
	});
	return [HINTS_HEADER, ...lines].join("\n");
}

/** Lower-cased, with whitespace collapsed: two texts that differ only so are the same words. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The lines the model reads about the replied message: what it is, by its number, or that a removal took it. */
function repliedLine(replied: Replied | undefined): string {
	if (replied === undefined) return "The words are not a reply.";
	if (replied.kind === "removed") return "The person replied to a weight that was removed already.";
	if (replied.kind === "other") return "The person replied to a message that is not one of their weights.";
	return "The person replied to a weight in the list above.";
}

/** The weights to show: the newest current ones, plus the replied weight when it is current and not among them. */
function shownOf(deps: WorkflowDeps, replied: Replied | undefined): { shown: Shown[]; newestKg?: number } {
	const newest = recentWeights(deps.db, CONFIG.weight.reader.records);
	const extra = replied?.kind === "current" && !newest.some((row) => row.task === replied.current.rowTask) ? [replied.current] : [];
	const rows = [...extra, ...newest.map((row) => ({ rowTask: row.task, kg: row.kg, at: row.at }))];
	return { shown: rows.map((row, index) => ({ number: index + 1, ...row })), newestKg: newest[0]?.kg };
}

/** The context of one message: the weights shown, the replied one, code's hints, the recent messages, and the facts code checks against. */
function contextOp(deps: WorkflowDeps): Op {
	return op({
		name: "weight.context",
		label: "reading your recent weights",
		where: "mac",
		inputs: { text: "private" },
		outputs: { needs: "private", facts: "private", shown: "private" },
		run: async (context: OpContext) => {
			const input = context.input as ReaderInput;
			const now = deps.now();
			const replied = repliedOf(deps, input);
			const { shown, newestKg } = shownOf(deps, replied);
			// The words about the weight: a part of a message is read on its own, the rest of the message is only context.
			const drafts = draftOf(input.text);
			const scored = scoreDrafts(input.text, drafts, CONFIG.intake.words, CONFIG.intake.score);
			const whole = normal(input.message) === normal(input.text) ? [] : [["The whole message, for context only:", input.message].join("\n")];
			const entries = recentHistory(deps.db, input.chatId, { before: input.messageId, now });
			const weightLines = shown.length === 0 ? ["The person has no weight logged yet."] : shown.map((row) => {
				const you = replied?.kind === "current" && row.rowTask === replied.current.rowTask ? " (replied to)" : "";
				return `#${row.number} ${formatKg(row.kg)} kg, ${dayWord(row.at, now, deps.zone)} ${clockOf(row.at, deps.zone)} (${ageText(now.getTime() - Date.parse(row.at))})${you}`;
			});
			const history = historyLines(entries, now);
			const needs = [
				["The person's current weights, newest first:", ...weightLines].join("\n"),
				repliedLine(replied),
				...(scored.length === 0 ? [] : [hintLines(scored)]),
				...whole,
				["Recent messages in this chat, oldest first:", ...(history.length === 0 ? ["none"] : history)].join("\n"),
				...(input.asked === undefined ? [] : [`The assistant asked the person this question: ${input.asked}. The person's comment on it is the last line of the words to read.`]),
			].join("\n\n");
			const plausible = CONFIG.weight.reader.plausibleKg;
			const facts: CheckFacts = {
				// The words about your weight, not the whole message: a message with two weights is two parts, and each reader keeps to its own.
				message: input.message,
				words: input.text,
				records: Object.fromEntries(shown.map((row) => [row.number, row.kg])),
				...(newestKg === undefined ? {} : { newestKg }),
				hints: scored.map((draft) => ({ kg: kgOf(draft.value, draft.unit), candidate: draft.candidate })),
				range: [plausible[0] ?? 0, plausible[1] ?? 0],
				sentAt: input.sentAt,
				zone: deps.zone,
			};
			return { needs, facts, shown };
		},
	});
}

/** One local model call that reads the message as actions. `ok` is false when no try gave a reply. */
function readOp(deps: WorkflowDeps): Op {
	return op({
		name: "weight.read",
		label: "reading your message",
		where: "mac",
		inputs: { message: "private", needs: "private" },
		outputs: { reading: "private" },
		run: async (context, inputs) => {
			const built = buildContext({
				moment: "start",
				rules: READER_RULES,
				tools: "No tools.",
				needs: String(inputs.needs),
				lessons: [],
				message: String(inputs.message),
				goal: READER_GOAL,
			});
			const value = (await localStep(deps, context.task, context.step, built, WEIGHT_ACTIONS)) as ModelActions | undefined;
			return { reading: value === undefined ? { ok: false, actions: [] } : { ok: true, actions: value.actions } };
		},
	});
}

/** The log code of a checked action: `weight.log`, `weight.change`, `weight.remove`, `weight.none.<why>` or `weight.ask.<why>`. */
function codeOf(item: Checked): string {
	if (item.do === "none") return `weight.none.${item.why}`;
	if (item.do === "ask") return `weight.ask.${item.why}`;
	return `weight.${item.do}`;
}

/** Checks each action code can check, and logs each decision by its code only. */
function checkOp(deps: WorkflowDeps): Op {
	return op({
		name: "weight.check",
		label: "checking your weights",
		where: "mac",
		inputs: { reading: "private", facts: "private" },
		outputs: { checked: "private" },
		run: async (context, inputs) => {
			const reading = inputs.reading as { ok: boolean; actions: ModelAction[] };
			const facts = inputs.facts as CheckFacts;
			const checked: Checked[] = reading.ok ? checkActions(reading.actions, facts) : [{ do: "none", why: "no_reading" }];
			for (const item of checked) deps.log.write({ level: "info", component: "intake", task: String(context.task), code: codeOf(item) });
			return { checked };
		},
	});
}

/** Writes each checked log, change and removal through the effects. Asks and nones write nothing. */
function actOp(deps: WorkflowDeps): Op {
	return op({
		name: "weight.act",
		label: "saving your weights",
		where: "mac",
		inputs: { checked: "private", shown: "private" },
		outputs: { saved: "private" },
		effects: ["storeWeight", "supersedeWeight"],
		run: async (context, inputs) => {
			const saved = writeAll(deps, context.effects, context.input as ReaderInput, inputs.checked as Checked[], inputs.shown as Shown[]);
			return { saved };
		},
	});
}

/** The question the checks left, as the reader's output: its first ask with its text, and its deadline. Undefined when none has a text. */
function questionOf(checked: readonly Checked[], shown: readonly Shown[], deps: WorkflowDeps): { asked: Ask; ask: { question: string; choices: string[]; deadline: number } } | undefined {
	const asked = checked.find((item): item is Ask => item.do === "ask" && askTextOf(item, shown, deps) !== undefined);
	const question = asked === undefined ? undefined : askTextOf(asked, shown, deps);
	if (asked === undefined || question === undefined) return undefined;
	const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * 60_000;
	return { asked, ask: { question, choices: choicesOf(asked), deadline } };
}

/**
 * Replies once to your message: a line per write. When nothing was saved and a check left a question, the reply sends nothing: its
 * output is the question, which the reader asks with its buttons (the answer step then acts on your answer). A write is replied as
 * before and drops any question. When every action is none and the message was a reply or a recent follow-up, nothing is said: the
 * message is read as a new one, as before (ticket 43). Otherwise a none says it logged nothing.
 */
function replyOp(deps: WorkflowDeps, reading: () => Kind): Op {
	return op({
		name: "weight.reader-reply",
		label: "telling you what changed",
		where: "mac",
		inputs: { checked: "private", saved: "private", shown: "private" },
		outputs: { asked: "private", ask: "private" },
		effects: ["reply", "react", "startTask"],
		run: async (context, inputs) => {
			const input = context.input as ReaderInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			const checked = inputs.checked as Checked[];
			const saved = inputs.saved as Saved[];
			if (saved.length === 0) {
				const question = questionOf(checked, inputs.shown as Shown[], deps);
				if (question !== undefined && input.rule === "comment") {
					// A comment was read once already: a second question would loop, so the reply says it is still unsure.
					await context.effects.reply(message, CONFIG.weight.stillUnsureText);
					return { asked: null, ask: null };
				}
				if (question !== undefined) return question;
				if (checked.every((item) => item.do === "none") && input.rule === "reply") {
					await context.effects.startTask(reading(), readingInput(message, input.message, input.sentAt, { rule: "read" }), {
						message,
						role: "ask",
						at: input.sentAt,
					});
					return { asked: null, ask: null };
				}
			}
			await context.effects.reply(message, saved.length === 0 ? CONFIG.weight.notLoggedText : saved.map(lineOf).join("\n"));
			if (saved.length > 0) await context.effects.react(message, CONFIG.telegram.reactions.success);
			return { asked: null, ask: null };
		},
	});
}

/**
 * The six ops of the weight reader. `reading` gives the reading kind, which a message that is not about a weight starts; `reader`
 * gives the weight reader's own kind, which a comment on a question starts again.
 */
export function weightReaderOps(deps: WorkflowDeps, reading: () => Kind, reader: () => Kind): Op[] {
	return [contextOp(deps), readOp(deps), checkOp(deps), actOp(deps), replyOp(deps, reading), weightAnswerOp(deps, reader)];
}
