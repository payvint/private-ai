/**
 * Ranking of food search results (ticket 15). Pure: no database. search.ts asks SQL for the candidates, and this file sorts
 * them. Words are compared in one form: lowercase, letters and digits only, and a plural made singular.
 */

/** What the ranking reads from a food. */
export interface Rankable {
	id: number;
	name: string;
	source: string;
	kcal: number | null;
}

/** A word in its singular form: "berries" to "berry", "tomatoes" to "tomato", "eggs" to "egg"; "glass" stays. */
export function singular(word: string): string {
	if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
	if (word.endsWith("oes")) return word.slice(0, -2);
	if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
	return word;
}

const SEPARATORS = /[\s,"]+/u;

function normalize(word: string): string {
	return singular(word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
}

/** The words of a text, each normalized, split on spaces, commas and quotes. Empty words are dropped. */
export function words(text: string): string[] {
	return text.split(SEPARATORS).map(normalize).filter((word) => word !== "");
}

/**
 * The words of a search: each word that is a synonym key (in its normalized form) is replaced by the synonym's words. Each
 * word is kept once, in order.
 */
export function queryWords(text: string, synonyms: Readonly<Record<string, string>>): string[] {
	const table = new Map(Object.entries(synonyms).map(([key, value]) => [normalize(key), words(value)]));
	const expanded = words(text).flatMap((word) => table.get(word) ?? [word]);
	return [...new Set(expanded)];
}

/**
 * The usual food for a query that is only a usual word (config's `usual`), or undefined. The query's words, without the neutral
 * words, must be exactly the words of one usual key. "chicken cooked" is the usual "chicken"; "chicken soup" is not. First the
 * query's words that mean the same (config's `usualAlike`) are changed: "porridge" is "oats" for this match only.
 */
export function usualName(
	query: string,
	usual: Readonly<Record<string, string>>,
	neutral: readonly string[],
	alike: Readonly<Record<string, string>> = {},
): string | undefined {
	const plain = new Set(neutral.flatMap((word) => words(word)));
	const asked = new Set(words(applyAlike(query, alike)).filter((word) => !plain.has(word)));
	if (asked.size === 0) return undefined;
	const match = Object.entries(usual).find(([key]) => sameWords(new Set(words(key)), asked));
	return match?.[1];
}

/**
 * The text with each alike phrase replaced by its word or words, in one pass: the replaced text is never matched again. Whole
 * words only, ignoring case. The alternatives are tried longest first, so "oat milk" is taken whole before "milk" can match it.
 */
function applyAlike(text: string, alike: Readonly<Record<string, string>>): string {
	const phrases = Object.keys(alike).sort((a, b) => b.length - a.length);
	if (phrases.length === 0) return text;
	const alternation = phrases.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|");
	const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternation})(?![\\p{L}\\p{N}])`, "giu");
	return text.replace(pattern, (match) => {
		const phrase = phrases.find((key) => key.toLowerCase() === match.toLowerCase());
		return phrase === undefined ? match : (alike[phrase] ?? match);
	});
}

function sameWords(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	return a.size === b.size && [...a].every((word) => b.has(word));
}

/** The text before the first comma, which is the food's own name in USDA's "Name, description" style. */
function firstSegment(name: string): string {
	return name.split(",")[0] ?? "";
}

/** A brand: at least 70% of the letters in the first segment are capitals, as in "BURGER KING" or "McDONALD'S". */
export function isBrand(name: string): boolean {
	const letters = [...firstSegment(name)].filter((char) => /\p{L}/u.test(char));
	if (letters.length === 0) return false;
	const capitals = letters.filter((char) => char !== char.toLowerCase()).length;
	return capitals >= 0.7 * letters.length;
}

/**
 * The foods, best first. The key, in order: no kcal last; query words the name lacks; a brand after a plain food; the first
 * segment's words all in the query, then some, then none; the other words that are neither query nor neutral words; the
 * source's place in the list (a source not in it last); the name's length; the id.
 */
export function rankFoods<T extends Rankable>(foods: readonly T[], query: readonly string[], neutral: readonly string[], sources: readonly string[]): T[] {
	const wanted = new Set(query);
	const plain = new Set(neutral.flatMap((word) => words(word)));
	return foods
		.map((food) => ({ food, key: keyOf(food, query, wanted, plain, sources) }))
		.sort((a, b) => compareKeys(a.key, b.key))
		.map(({ food }) => food);
}

function keyOf(food: Rankable, query: readonly string[], wanted: ReadonlySet<string>, neutral: ReadonlySet<string>, sources: readonly string[]): number[] {
	const nameWords = words(food.name);
	const named = new Set(nameWords);
	const first = words(firstSegment(food.name));
	const firstHits = first.filter((word) => wanted.has(word)).length;
	const sourceIndex = sources.indexOf(food.source);
	return [
		food.kcal === null ? 1 : 0,
		query.filter((word) => !named.has(word)).length,
		isBrand(food.name) ? 1 : 0,
		first.length > 0 && firstHits === first.length ? 0 : firstHits > 0 ? 1 : 2,
		nameWords.filter((word) => !wanted.has(word) && !neutral.has(word)).length,
		sourceIndex === -1 ? sources.length : sourceIndex,
		food.name.length,
		food.id,
	];
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
	for (let i = 0; i < a.length; i += 1) {
		const difference = (a[i] ?? 0) - (b[i] ?? 0);
		if (difference !== 0) return difference;
	}
	return 0;
}
