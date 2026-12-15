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

/** The unit words code knows, mapped to the unit they stand for. */
const UNITS: Readonly<Record<string, WeightUnit>> = {
	kg: "kg",
	kgs: "kg",
	kilo: "kg",
	kilos: "kg",
	lb: "lb",
	lbs: "lb",
	pound: "lb",
	pounds: "lb",
};

const WEIGHT = /(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|lbs?|pounds?)\b/giu;

/** The weights in a message, in the order they appear. A value that is not above zero is not a weight. */
export function draftOf(text: string): DraftWeight[] {
	const drafts: DraftWeight[] = [];
	for (const match of text.matchAll(WEIGHT)) {
		const value = Number((match[1] ?? "").replace(",", "."));
		const unit = UNITS[(match[2] ?? "").toLowerCase()];
		if (unit === undefined || !Number.isFinite(value) || value <= 0) continue;
		drafts.push({ kind: "weight", value, unit, text: match[0] });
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
