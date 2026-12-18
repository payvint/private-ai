/**
 * Code's first reading of a message (architecture, section 4): "70.2 kg" looks like a weight. It is only a draft: the local
 * model checks it every time, and may overrule it. This file reads nothing but weights with a unit, so it is pure.
 */

export type WeightUnit = "kg" | "lb";

export interface DraftWeight {
	kind: "weight";
	value: number;
	unit: WeightUnit;
	/** The words in the message that the draft comes from, such as "70.2 kg". */
	text: string;
}

/** The words that mean pounds. Every other unit word the pattern matches means kilograms. */
const POUND_WORDS = new Set(["lb", "lbs", "pound", "pounds"]);

/** The unit a weight word stands for. */
function unitOf(word: string): WeightUnit {
	return POUND_WORDS.has(word.toLowerCase()) ? "lb" : "kg";
}

const WEIGHT = /(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|lbs?|pounds?)\b/giu;

/** A unit word, also straight after a number ("72kg"), but not inside a longer word. */
const UNIT_WORD = /(?<!\p{L})(kgs?|kilos?|lbs?|pounds?)\b/iu;

/** The unit a message writes, from its first unit word, or undefined when it writes none. Used to read a follow-up's value. */
export function unitWritten(text: string): WeightUnit | undefined {
	const match = UNIT_WORD.exec(text);
	return match === null ? undefined : unitOf(String(match[1]));
}

/** The weights in a message, in the order they appear. A value that is not a finite number above zero is not a weight. */
export function draftOf(text: string): DraftWeight[] {
	const drafts: DraftWeight[] = [];
	for (const match of text.matchAll(WEIGHT)) {
		const value = Number(String(match[1]).replace(",", "."));
		if (!Number.isFinite(value) || value <= 0) continue;
		drafts.push({ kind: "weight", value, unit: unitOf(String(match[2])), text: match[0] });
	}
	return drafts;
}

/**
 * A question about how the weight is going, such as "how's my weight going?". Code reads it as a weight question, so the
 * trend workflow answers it. The model still reads every message first; this only picks the workflow for a question it read.
 */
export function isWeightTrendAsk(text: string): boolean {
	return /\bweight\b/i.test(text) && /\b(going|trend|average|progress|doing)\b/i.test(text);
}
