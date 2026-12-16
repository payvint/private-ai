/**
 * The code rule for a clear weight. A message is a clear weight only when code's draft finds exactly one weight and every other
 * word in the message is on the list in config (weight.clearWords). Code can say why each word is allowed, so nothing is logged
 * on a model's say-so alone. Any number or word outside the list makes the message not clear. This file is pure.
 */
import type { DraftWeight } from "./draft.ts";

/** The words of a message, lower-cased. Digits and other symbols split words, so a second number is a word of its own. */
function wordsOf(text: string): string[] {
	return text.toLowerCase().split(/[^\p{L}\d/]+/u).filter((word) => word.length > 0);
}

/** True when the message is one weight, with only the allowed words around it. */
export function isClearWeight(text: string, drafts: readonly DraftWeight[], allowed: readonly string[]): boolean {
	const [only, second] = drafts;
	if (only === undefined || second !== undefined) return false;
	const rest = text.replace(only.text, " ");
	const words = new Set(allowed.map((word) => word.toLowerCase()));
	return wordsOf(rest).every((word) => words.has(word));
}
