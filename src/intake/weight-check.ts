/**
 * Code's check of each action the local model reads from a message about your weight (ticket 50). An action is checked against the
 * words you wrote (its quote must be in the message or in the part's words, and a value must be written in the quote), the weights shown to the model
 * (a change or removal must name one of them), the plausible range, and code's hints (a weight the hints read as not yours is asked
 * about), and the model's own `sure`: an action it is not sure of is asked about. The result is a log, a change, a removal, a question
 * to you, or a none, each with its reason. This file is pure.
 */
import { numbersIn } from "../workflows/reply.ts";
import { kgOf as weightKg } from "../workflows/weight.ts";
import { unitWritten, type WeightUnit } from "./draft.ts";
import { withDay } from "./weight-day.ts";
import type { ModelAction } from "./weight-schema.ts";

/** Why an action is none: the model said so, or a check failed. The op writes it in the log: `weight.none.<why>`. */
export type NoneWhy =
	| "model_none"
	| "no_reading"
	| "no_record"
	| "no_value"
	| "not_yours"
	| "value_not_written"
	| "one_write"
	| "no_answer"
	| "answered_no"
	| "comment"
	| "out_of_range"
	| "day_not_yours";

/** Why the reader asks you: the unit is unknown, the weight is out of range, a hint reads it as not yours, the model is not sure, or two writes disagree. */
export type AskWhy = "no_unit" | "out_of_range" | "hint_not_yours" | "model_unsure" | "two_writes" | "bad_day";

/** What the facts give code: the message and its words, the shown weights (number to kg), the newest weight, the hints, and the plausible range. */
export interface CheckFacts {
	/** Your whole message, for context: a quote may come from it, but its value must be in the part's words (`words`). */
	message: string;
	/** The part's words: the words about your weight, which a log or change's value must be written in when it quotes the message. */
	words: string;
	/** The weights shown to the model, by their number, in kg. A number not here is not a weight the model was shown. */
	records: Readonly<Record<number, number>>;
	/** The kg of your newest weight, when you have one. */
	newestKg?: number;
	/** Each weight code found in the message: its kg, and whether it reads as your own weight. */
	hints: readonly { kg: number; candidate: boolean }[];
	/** The plausible range in kg, from config: [low, high]. */
	range: readonly [number, number];
	/** When you sent the message, as an ISO string: a day words name is counted from it. */
	sentAt: string;
	/** The zone the day is counted in (undefined = the Mac's zone). */
	zone: string | undefined;
}

/** A checked action: a log, a change or a removal to run, a question to ask you, or a none that does nothing. */
export type Checked =
	| { do: "log"; kg: number; at?: string }
	| { do: "change"; record: number; kg: number; at?: string }
	| { do: "remove"; record: number }
	| { do: "ask"; kind: "body"; value: number; kg: number; why: AskWhy; at?: string }
	| { do: "ask"; kind: "unit"; value: number; why: AskWhy }
	| { do: "ask"; kind: "change"; record: number; kg: number; why: AskWhy; at?: string }
	| { do: "ask"; kind: "day"; kg: number; words: string; why: AskWhy }
	| { do: "ask"; kind: "remove"; record: number; why: AskWhy }
	| { do: "ask"; kind: "which"; kgs: number[]; why: AskWhy }
	| { do: "none"; why: NoneWhy };

/** Whitespace collapsed and lower-cased, so a quote matches the words it was copied from. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when the quote is in one of the given texts. An empty quote is in none of them. */
function quoteIsYours(quote: string, texts: readonly string[]): boolean {
	const found = normal(quote);
	return found !== "" && texts.some((text) => normal(text).includes(found));
}

/**
 * The unit of a log or change: the unit the quote writes, else the one that puts `value` nearest the newest weight (kg on a tie).
 * Undefined when the quote writes none and there is no newest weight.
 */
function unitFor(value: number, quote: string, newestKg: number | undefined): WeightUnit | undefined {
	const written = unitWritten(quote);
	if (written !== undefined) return written;
	if (newestKg === undefined) return undefined;
	return Math.abs(value - newestKg) <= Math.abs(weightKg(value, "lb") - newestKg) ? "kg" : "lb";
}

/** True when a hint reads the same weight as `kg`, to the tenth of a gram. */
function hintAt(kg: number, facts: CheckFacts): { kg: number; candidate: boolean } | undefined {
	return facts.hints.find((hint) => Math.abs(hint.kg - kg) < 0.0001);
}

/** True when the quote is in your whole message or in the part's words. A quote from an earlier message is not yours now. */
function quoteIsYoursNow(quote: string, facts: CheckFacts): boolean {
	return quoteIsYours(quote, [facts.message, facts.words]);
}

/** A remove or change names a weight that was shown: undefined when it does not. */
function shownRecord(action: ModelAction, facts: CheckFacts): number | undefined {
	const record = action.record;
	if (record === undefined || facts.records[record] === undefined) return undefined;
	return record;
}

/** Checks the kilograms of a value: its unit, its range and the hints. Returns the kg to store, or the checked action that stops it. */
function kilogramsOf(value: number, action: ModelAction, facts: CheckFacts): { kg: number } | { stop: Checked } {
	const unit = unitFor(value, action.quote, facts.newestKg);
	if (unit === undefined) return { stop: { do: "ask", kind: "unit", value, why: "no_unit" } };
	const kg = weightKg(value, unit);
	const [low, high] = facts.range;
	if (!(kg >= low && kg <= high)) return { stop: { do: "ask", kind: "body", value, kg, why: "out_of_range" } };
	const hint = hintAt(kg, facts);
	if (hint !== undefined && !hint.candidate) return { stop: { do: "ask", kind: "body", value, kg, why: "hint_not_yours" } };
	return { kg };
}

/** Checks a log or a change: its value must be a number above zero, written in your words. Then the kilograms are checked. */
function weightOf(action: ModelAction, facts: CheckFacts): { kg: number; value: number } | { stop: Checked } {
	// A value the model wrote with float noise (70.00000000000001) is the number in the words: 6 decimals is enough.
	const written = action.value === undefined ? undefined : Number(action.value.toFixed(6));
	const value = written;
	if (value === undefined || !(value > 0)) return { stop: { do: "none", why: "no_value" } };
	// A number you never wrote is never asked about: asking would put words in your mouth.
	if (!quoteIsYoursNow(action.quote, facts)) return { stop: { do: "none", why: "not_yours" } };
	if (!numbersIn(action.quote).includes(value)) return { stop: { do: "none", why: "value_not_written" } };
	// A quote from the whole message must have its value in the part's own words, so a part never takes another part's number.
	const now = quoteIsYours(action.quote, [facts.message, facts.words]);
	if (now && !numbersIn(facts.words).includes(value)) return { stop: { do: "none", why: "value_not_written" } };
	const kilos = kilogramsOf(value, action, facts);
	return "stop" in kilos ? kilos : { ...kilos, value };
}

/** A removal that passed its checks: a removal, or a question when the model is not sure. */
function removalOf(action: ModelAction, facts: CheckFacts): Checked {
	const record = shownRecord(action, facts);
	if (record === undefined) return { do: "none", why: "no_record" };
	if (!quoteIsYoursNow(action.quote, facts)) return { do: "none", why: "not_yours" };
	return action.sure ? { do: "remove", record } : { do: "ask", kind: "remove", record, why: "model_unsure" };
}

/** A log or change that passed its checks: a write, or a question when the model is not sure. */
function writeOf(action: ModelAction, record: number | undefined, weight: { kg: number; value: number }): Checked {
	if (record === undefined) {
		return action.sure ? { do: "log", kg: weight.kg } : { do: "ask", kind: "body", value: weight.value, kg: weight.kg, why: "model_unsure" };
	}
	return action.sure ? { do: "change", record, kg: weight.kg } : { do: "ask", kind: "change", record, kg: weight.kg, why: "model_unsure" };
}

/**
 * Checks one action of the model. Every check runs first, as before: a failed check keeps its result, so code never asks about a number
 * you did not write. A write that passes them all is asked about when the model is not sure of it (`sure` false).
 */
export function checkAction(action: ModelAction, facts: CheckFacts): Checked {
	if (action.action === "none") return { do: "none", why: "model_none" };
	if (action.action === "remove") return removalOf(action, facts);
	let record: number | undefined;
	if (action.action === "change") {
		record = shownRecord(action, facts);
		if (record === undefined) return { do: "none", why: "no_record" };
	}
	const weight = weightOf(action, facts);
	if ("stop" in weight) return weight.stop;
	return withDay(writeOf(action, record, weight), action, facts);
}

/** True for a write: a log, a change or a removal. */
function isWrite(item: Checked): boolean {
	return item.do === "log" || item.do === "change" || item.do === "remove";
}

/** Drops any item equal to an earlier one: the same kind, fields and values, compared as JSON. */
function withoutRepeats(items: readonly Checked[]): Checked[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		const key = JSON.stringify(item);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** The kilograms of a candidate for a which question: a log, a change, or an unsure body or change ask. Undefined for anything else. */
function candidateKg(item: Checked): number | undefined {
	if (item.do === "log" || item.do === "change") return item.kg;
	if (item.do === "ask" && item.why === "model_unsure" && (item.kind === "body" || item.kind === "change")) return item.kg;
	return undefined;
}

/**
 * Checks every action of the model, in order. An empty list of actions checks to nothing. Four rules, in order:
 * 1. A repeat of an earlier item is dropped.
 * 2. The candidates for a which question are the logs, the changes, and the unsure body or change asks.
 * 3. If the candidates hold two or more different kilograms, the first candidate becomes one which ask with those kilograms (two_writes),
 *    the other candidates are dropped, and any other write (a removal) becomes one_write.
 * 4. Otherwise the first write (a log, a change or a removal) is kept, and every later write becomes one_write: the store keeps one
 *    weight per task, and a second write from one message is more likely a misreading than a second weight. A message with two
 *    weights is two parts, each its own task (ticket 51).
 * Everything else (other asks, nones, unit asks) passes through unchanged.
 */
export function checkActions(actions: readonly ModelAction[], facts: CheckFacts): Checked[] {
	const checked = withoutRepeats(actions.map((action) => checkAction(action, facts)));
	const kgs: number[] = [];
	for (const item of checked) {
		const kg = candidateKg(item);
		if (kg !== undefined && !kgs.includes(kg)) kgs.push(kg);
	}
	if (kgs.length >= 2) {
		let placed = false;
		return checked.flatMap((item): Checked[] => {
			if (candidateKg(item) !== undefined) {
				if (placed) return [];
				placed = true;
				return [{ do: "ask", kind: "which", kgs, why: "two_writes" }];
			}
			return isWrite(item) ? [{ do: "none", why: "one_write" }] : [item];
		});
	}
	let kept = false;
	return checked.map((item) => {
		if (!isWrite(item)) return item;
		if (!kept) {
			kept = true;
			return item;
		}
		return { do: "none", why: "one_write" };
	});
}
