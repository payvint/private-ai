/**
 * The grams of one food item (ticket 16). Grams or millilitres you wrote are exact. Otherwise the grams come from, in order: your default
 * for the food, a portion from the database that matches the unit, or a default in config. Each source has a range, a share above and
 * below the grams (config `food.ranges`). This file is pure.
 */
import { CONFIG } from "../../config.ts";

/** Where the grams came from: what you wrote, your default, a portion of the database, the usual portion, or a default in config. */
export type GramsSource = "written" | "yours" | "portion" | "usual" | "default";

/** The grams of an item, with the range they may be in, and the source. */
export interface Grams {
	grams: number;
	low: number;
	high: number;
	source: GramsSource;
}

/** A portion of a food in the database: its label ("1 medium") and its grams. */
export interface Portion {
	label: string;
	grams: number;
}

const food = CONFIG.food;
const UNITS: Record<string, string[]> = food.units;
const TO_BASE: Record<string, number> = food.toBase;
const DEFAULT_GRAMS: Record<string, number> = food.defaultGrams;
const MEASURES = ["cup", "tbsp", "tsp", "slice"];
const WRITTEN = ["g", "kg"];
const WRITTEN_DENSITY = ["ml", "l"];

/** The words of a label, lower case: "1 cup, chopped" is ["1", "cup", "chopped"]. */
function wordsOf(label: string): string[] {
	return [...label.toLowerCase().matchAll(/[\p{L}\d]+/gu)].map((match) => match[0]);
}

function withRange(grams: number, source: GramsSource): Grams {
	const share: number = food.ranges[source];
	return { grams, low: grams * (1 - share), high: grams * (1 + share), source };
}

/** The leading number of a label ("2 slices" is 2), or 1 when it has none. */
function perOf(label: string): number {
	const match = /^\s*(\d+(?:\.\d+)?)/.exec(label);
	return match === null ? 1 : Number(match[1]);
}

/** The usual portion: the one labelled `usualPortion`, when the database has it. */
function usualOf(portions: readonly Portion[]): Portion | undefined {
	return portions.find((portion) => portion.label === food.usualPortion);
}

/** No amount and no unit: your default, else the usual portion, else the first portion, else a serving. */
function noAmount(portions: readonly Portion[], yours: number | undefined): Grams {
	if (yours !== undefined) return withRange(yours, "yours");
	const usual = usualOf(portions);
	if (usual !== undefined) return withRange(usual.grams, "usual");
	const first = portions[0];
	if (first !== undefined) return withRange(first.grams, "portion");
	return withRange(food.defaultGrams.serving, "default");
}

/** A piece: the portion with the first piece word (in the order of the words), else your default, else the usual, else a piece. */
function piece(amount: number, portions: readonly Portion[], yours: number | undefined): Grams {
	for (const word of food.pieceWords) {
		const portion = portions.find((candidate) => wordsOf(candidate.label).includes(word));
		if (portion !== undefined) return withRange(portion.grams * amount, "portion");
	}
	if (yours !== undefined) return withRange(yours * amount, "yours");
	const usual = usualOf(portions);
	if (usual !== undefined) return withRange(usual.grams * amount, "usual");
	return withRange(food.defaultGrams.piece * amount, "default");
}

/** A cup, spoon or slice: the portion with its word, per the label's leading number, else the default for the unit. */
function measure(unit: string, amount: number, portions: readonly Portion[]): Grams {
	const words = UNITS[unit] ?? [];
	const portion = portions.find((candidate) => wordsOf(candidate.label).some((word) => words.includes(word)));
	if (portion !== undefined) return withRange((portion.grams / perOf(portion.label)) * amount, "portion");
	return withRange((DEFAULT_GRAMS[unit] ?? food.defaultGrams.piece) * amount, "default");
}

/** Grams or millilitres you wrote: kilograms and litres are scaled to grams, and millilitres and litres use the density in config. */
function written(unit: string, amount: number): Grams {
	const density = WRITTEN_DENSITY.includes(unit) ? food.mlDensity : 1;
	return withRange(amount * (TO_BASE[unit] ?? 1) * density, "written");
}

/**
 * The grams of an item: `amount` and `unit` are what the words say (from foodHints), `portions` are the database's portions of the
 * food, and `yours` is your default grams for it (undefined when you have none).
 */
export function gramsOf(item: { amount?: number; unit?: string }, portions: readonly Portion[], yours: number | undefined): Grams {
	const { amount, unit } = item;
	if (unit === undefined) return amount === undefined ? noAmount(portions, yours) : piece(amount, portions, yours);
	if (WRITTEN_DENSITY.includes(unit) || WRITTEN.includes(unit)) return written(unit, amount ?? 1);
	if (MEASURES.includes(unit)) return measure(unit, amount ?? 1, portions);
	return piece(amount ?? 1, portions, yours);
}
