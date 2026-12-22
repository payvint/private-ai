/**
 * The answer step of the fields setting (ticket 19): acts on your answer. Approve stores the setting (every field on the first question,
 * the proposed list after a comment); Change, and a Yes or No to each field, go on through the fields; any other text is a comment, which
 * starts a new reading. No answer in time stores nothing. Each start and each store goes through the effects, so a step that runs again
 * does them once.
 */
import { CONFIG } from "../config.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { Kind } from "../core/runtime/types.ts";
import { BRIEF_FIELDS_ID } from "../store/brief-fields.ts";
import { allFields, fieldsLine, type FieldsInput, type FieldsPending } from "../intake/fields-set.ts";
import { op } from "./food-reader.ts";

const T = CONFIG.training.brief.texts;

/** What an answer does next: store a list, go on to a field, or read a comment. */
export type FieldsDecision =
	| { do: "store"; list: string[] }
	| { do: "change"; index: number; answers: string[] }
	| { do: "comment"; text: string; comments: number; proposed?: string[] };

/** Lower-cased, whitespace collapsed: an answer matches a button's words however they are written. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/gu, " ").trim();
}

/** The words of the buttons and the answers, normalized, and the comment an answer that matches none of them is. */
interface Words {
	words: string;
	comment: (comments: number, proposed?: string[]) => FieldsDecision;
}

/** The first question: Approve stores every field, Change starts the fields, and any other text is a comment. */
function showDecision(answer: Words, all: readonly string[]): FieldsDecision {
	if (answer.words === normal(T.fieldsApprove)) return { do: "store", list: [...all] };
	return answer.words === normal(T.fieldsChange) ? { do: "change", index: 0, answers: [] } : answer.comment(1);
}

/** A field's question: Yes adds the field, No leaves it out, and the last field stores the list. */
function changeDecision(pending: { index: number; answers: string[] }, answer: Words, all: readonly string[]): FieldsDecision {
	const yes = normal(CONFIG.weight.yesLabel);
	if (answer.words !== yes && answer.words !== normal(CONFIG.weight.noLabel)) return answer.comment(1);
	const answers = answer.words === yes ? [...pending.answers, all[pending.index] ?? ""] : pending.answers;
	return pending.index + 1 < all.length ? { do: "change", index: pending.index + 1, answers } : { do: "store", list: answers };
}

/** The setting after a comment: Approve stores the proposed list, Change starts the fields, and another comment reads again. */
function confirmDecision(pending: { proposed: string[]; comments: number }, answer: Words): FieldsDecision {
	if (answer.words === normal(T.fieldsApprove)) return { do: "store", list: pending.proposed };
	return answer.words === normal(T.fieldsChange) ? { do: "change", index: 0, answers: [] } : answer.comment(pending.comments + 1, pending.proposed);
}

/** The decision of an answer to the question a setting is at. `all` is every field, for the first question's Approve. */
export function decisionOf(pending: FieldsPending, answer: string, all: readonly string[]): FieldsDecision {
	const words = normal(answer);
	const comment = (count: number, proposed?: string[]): FieldsDecision => ({ do: "comment", text: answer, comments: count, ...(proposed === undefined ? {} : { proposed }) });
	const given: Words = { words, comment };
	if (pending.mode === "show") return showDecision(given, all);
	if (pending.mode === "change") return changeDecision(pending, given, all);
	return confirmDecision(pending, given);
}

/** Stores the list, and says what Claude will see. */
async function store(context: OpContext, input: FieldsInput, list: string[]): Promise<void> {
	const message = { chatId: input.chatId, messageId: input.messageId };
	context.effects.putFact(BRIEF_FIELDS_ID, JSON.stringify(list));
	await context.effects.reply(message, fieldsLine(list));
	await context.effects.react(message, CONFIG.telegram.reactions.success);
}

/** Starts the next question of the setting, as a new task of the plan, with the input it needs. */
async function restart(context: OpContext, kind: Kind, input: FieldsInput, next: Partial<FieldsInput>): Promise<void> {
	const message = { chatId: input.chatId, messageId: input.messageId };
	const fresh: FieldsInput = { chatId: input.chatId, messageId: input.messageId, text: "", message: "", sentAt: input.sentAt, rule: "comment", comments: 0, ...next };
	await context.effects.startTask(kind, fresh, { message, role: "ask", at: input.sentAt });
}

/** The answer op: acts on the decision the answer gives. `setting` gives the fields plan's kind, which a change or a comment starts again. */
export function answerOp(setting: () => Kind): Op {
	return op({
		name: "fields.answer",
		label: "acting on your answer",
		inputs: { asked: "private", pending: "private" },
		outputs: {},
		effects: ["putFact", "reply", "react", "startTask"],
		run: async (context, inputs) => {
			const asked = inputs.asked as { question: string } | null | undefined;
			if (asked === null || asked === undefined) return {};
			const input = context.input as FieldsInput;
			if (context.answer === undefined) {
				await context.effects.reply({ chatId: input.chatId, messageId: input.messageId }, CONFIG.intake.expiredText);
				return {};
			}
			const decision = decisionOf(inputs.pending as FieldsPending, context.answer, allFields());
			if (decision.do === "store") await store(context, input, decision.list);
			else if (decision.do === "change") await restart(context, setting(), input, { mode: "change", index: decision.index, answers: decision.answers });
			else await restart(context, setting(), input, { mode: "comment", text: decision.text, message: decision.text, comments: decision.comments, ...(decision.proposed === undefined ? {} : { proposed: decision.proposed }) });
			return {};
		},
	});
}
