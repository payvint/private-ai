/**
 * The fields Claude may see (ticket 19): the list of the fields, their words, what a reading of your comment makes of the setting, and
 * how many comments a question takes before it stops. Pure: the list comes from config and the store, and a reading comes in from the model.
 */
import { CONFIG } from "../../../../config.ts";
import { BRIEF_FIELD_NAMES } from "../../../../store/brief-fields.ts";
import { fill } from "../../../core/text.ts";

const B = CONFIG.training.brief;
const T = B.texts;
const WORDS: Record<string, string> = Object.fromEntries(Object.entries(B.fields).map(([name, field]) => [name, field.description]));

/** What the model reads from your comment: the fields it turns on and off. */
export interface FieldsReading {
	on: string[];
	off: string[];
}

/** The question the setting holds for your answer: the fields approved so far, in a change, or the list a comment proposed. */
export type FieldsPending = { mode: "show" } | { mode: "change"; index: number; answers: string[] } | { mode: "confirm"; proposed: string[]; comments: number };

/** The input of the fields plan: where the reply goes, what the setting step is doing, and what it has so far. */
export interface FieldsInput {
	chatId: number;
	messageId: number;
	text: string;
	message: string;
	sentAt: string;
	replyTo?: number;
	rule: "command" | "reply" | "read" | "comment";
	mode?: "show" | "change" | "comment";
	index?: number;
	answers?: string[];
	comments?: number;
	proposed?: string[];
}

/** Every field, in config's order. */
export function allFields(): string[] {
	return [...BRIEF_FIELD_NAMES];
}

/** The names in config's order, each once, whatever order they came in. */
export function inConfigOrder(names: Iterable<string>): string[] {
	const set = new Set(names);
	return BRIEF_FIELD_NAMES.filter((name) => set.has(name));
}

/** The words of a list of fields: each one's description, joined, or the word for none. */
export function describeFields(names: readonly string[]): string {
	return names.length === 0 ? T.fieldsNone : names.map((name) => WORDS[name] ?? name).join(", ");
}

/** The line that says what Claude will see: "Claude will see: goal time, race type." */
export function fieldsLine(names: readonly string[]): string {
	return fill(T.fieldsLine, { fields: describeFields(names) });
}

/** The question for one field: "Send your goal time to Claude?". */
export function fieldQuestion(name: string): string {
	return fill(T.fieldQuestion, { description: WORDS[name] ?? name });
}

/**
 * The setting a reading makes of the baseline: the fields it turns on are added and the ones it turns off removed (off is read last),
 * in config's order. Undefined when it names a field outside the list: the whole reading is refused, so nothing changes.
 */
export function applyReading(baseline: readonly string[], reading: FieldsReading): string[] | undefined {
	const named = [...reading.on, ...reading.off];
	if (!named.every((name) => BRIEF_FIELD_NAMES.includes(name))) return undefined;
	const set = new Set(baseline);
	for (const name of reading.on) set.add(name);
	for (const name of reading.off) set.delete(name);
	return inConfigOrder(set);
}

/** Whether a question takes no more comments: the comment that reaches the limit is the last one it reads. */
export function commentsStop(comments: number): boolean {
	return comments >= B.commentLimit;
}
