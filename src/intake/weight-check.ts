/**
 * Code's check of each action the local model reads from a message about your weight (ticket 50). An action is checked against the
 * words you wrote (its quote must be in one of your texts, and a value must be written in the quote), the weights shown to the model
 * (a change or removal must name one of them), the plausible range, and code's hints (a weight the hints read as not yours is asked
 * about). The result is a log, a change, a removal, a question to you, or a none, each with its reason. This file is pure.
 */
import { numbersIn } from "../workflows/reply.ts";
import { kgOf as weightKg } from "../workflows/weight.ts";
import { unitWritten, type WeightUnit } from "./draft.ts";
import type { ModelAction } from "./weight-schema.ts";

/** Why an action is none: the model said so, or a check failed. The op writes it in the log: `weight.none.<why>`. */
export type NoneWhy = "model_none" | "no_reading" | "no_record" | "no_value" | "not_yours" | "value_not_written" | "one_write";

/** Why the reader asks you: the unit is unknown, the weight is out of range, or a hint reads it as not yours. */
export type AskWhy = "no_unit" | "out_of_range" | "hint_not_yours";

/** What the facts give code: your own texts, the shown weights (number to kg), the newest weight, the hints, and the plausible range. */
export interface CheckFacts {
	/** Your texts: the words about your weight in this message, and your messages in the history given. */
	texts: readonly string[];
	/** The weights shown to the model, by their number, in kg. A number not here is not a weight the model was shown. */
	records: Readonly<Record<number, number>>;
	/** The kg of your newest weight, when you have one. */
	newestKg?: number;
	/** Each weight code found in the message: its kg, and whether it reads as your own weight. */
	hints: readonly { kg: number; candidate: boolean }[];
	/** The plausible range in kg, from config: [low, high]. */
	range: readonly [number, number];
}

/** A checked action: a log, a change or a removal to run, a question to ask you, or a none that does nothing. */
export type Checked =
	| { do: "log"; kg: number }
	| { do: "change"; record: number; kg: number }
	| { do: "remove"; record: number }
	| { do: "ask"; kind: "body"; value: number; kg: number; why: AskWhy }
	| { do: "ask"; kind: "unit"; value: number; why: AskWhy }
	| { do: "none"; why: NoneWhy };

/** Whitespace collapsed and lower-cased, so a quote matches the words it was copied from. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when the quote is in one of the texts you wrote. An empty quote is in none of them. */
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
function weightOf(action: ModelAction, facts: CheckFacts): { kg: number } | { stop: Checked } {
	const value = action.value;
	if (value === undefined || !(value > 0)) return { stop: { do: "none", why: "no_value" } };
	const yours = quoteIsYours(action.quote, facts.texts);
	// A number you never wrote is never asked about: asking would put words in your mouth.
	if (!yours) return { stop: { do: "none", why: "not_yours" } };
	if (!numbersIn(action.quote).includes(value)) return { stop: { do: "none", why: "value_not_written" } };
	return kilogramsOf(value, action, facts);
}

/** Checks one action of the model. */
export function checkAction(action: ModelAction, facts: CheckFacts): Checked {
	if (action.action === "none") return { do: "none", why: "model_none" };
	if (action.action === "remove") {
		const record = shownRecord(action, facts);
		if (record === undefined) return { do: "none", why: "no_record" };
		if (!quoteIsYours(action.quote, facts.texts)) return { do: "none", why: "not_yours" };
		return { do: "remove", record };
	}
	let record: number | undefined;
	if (action.action === "change") {
		record = shownRecord(action, facts);
		if (record === undefined) return { do: "none", why: "no_record" };
	}
	const weight = weightOf(action, facts);
	if ("stop" in weight) return weight.stop;
	return record === undefined ? { do: "log", kg: weight.kg } : { do: "change", record, kg: weight.kg };
}

/**
 * Checks every action of the model, in order. An empty list of actions checks to nothing. A message makes at most one write (a
 * log, a change or a removal): the store keeps one weight per task, and a second write from one message is more likely a misreading
 * than a second weight. A message with two weights is two parts, each its own task (ticket 51).
 */
export function checkActions(actions: readonly ModelAction[], facts: CheckFacts): Checked[] {
	let wrote = false;
	return actions.map((action) => {
		const checked = checkAction(action, facts);
		if (checked.do !== "log" && checked.do !== "change" && checked.do !== "remove") return checked;
		if (wrote) return { do: "none", why: "one_write" };
		wrote = true;
		return checked;
	});
}
