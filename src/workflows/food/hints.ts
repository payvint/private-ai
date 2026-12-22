/**
 * The amounts a food message says (ticket 16): every amount code can read in the words, in order, with the unit it has. An amount is
 * digits or a number word; a unit word after it is that unit, and any other word after it makes it a piece. Code reads the amounts
 * and hands them to the food reader as hints. This file is pure.
 */
import { CONFIG } from "../../config.ts";

/** One amount the words say: its value, its canonical unit, and the words it was read from, as written. */
export interface Hint {
	amount: number;
	unit: string;
	text: string;
}

/** A number (digits with a decimal comma or point, or a fraction), or a word: the tokens an amount can be read from. */
const TOKEN = /\d+(?:[.,/]\d+)?|\p{L}+/gu;

const unitOf = new Map<string, string>();
for (const [unit, words] of Object.entries(CONFIG.food.units)) {
	for (const word of words) unitOf.set(word, unit);
}
const numberWords = new Map<string, number>(Object.entries(CONFIG.food.numberWords));

/** A fraction such as "1/2": its top and bottom numbers. */
const FRACTION = /^(\d+)\/(\d+)$/;

/** The value a token says as an amount, or undefined when it says none: a number word, a fraction, or a number (a decimal comma is a point). */
function amountOf(token: string): number | undefined {
	const word = numberWords.get(token);
	if (word !== undefined) return word;
	const fraction = FRACTION.exec(token);
	if (fraction !== null) return Number(fraction[1]) / Number(fraction[2]);
	const value = Number(token.replace(",", "."));
	return Number.isNaN(value) ? undefined : value;
}

/** Every amount in the words, in order. A number with no word after it is skipped, and so is one followed by another number. */
export function foodHints(words: string): Hint[] {
	const tokens = [...words.matchAll(TOKEN)].map((match) => ({
		raw: match[0],
		lower: match[0].toLowerCase(),
		start: match.index,
	}));
	const hints: Hint[] = [];
	let used = false;
	for (const [i, token] of tokens.entries()) {
		if (used) {
			used = false;
			continue;
		}
		const amount = amountOf(token.lower);
		const next = tokens[i + 1];
		if (amount === undefined || next === undefined || /^\d/.test(next.lower)) continue;
		const unit = unitOf.get(next.lower) ?? "piece";
		hints.push({ amount, unit, text: words.slice(token.start, next.start + next.raw.length) });
		used = true;
	}
	return hints;
}
