import { describe, expect, it } from "vitest";
import { isBrand, type Rankable, queryWords, rankFoods, singular, usualName, words } from "../../../../src/workflows/food/nutrition/rank.ts";

const NEUTRAL = ["raw", "NFS", "cooked", "whole", "plain"];
const SOURCES = ["foundation", "sr_legacy", "fndds"];
const SYNONYMS = { toast: "bread white toasted", porridge: "oatmeal", fries: "french fries" };

function food(id: number, name: string, kcal: number | null = 100, source = "foundation"): Rankable {
	return { id, name, source, kcal };
}

function ids(foods: Rankable[], query: string[], sources: string[] = SOURCES): number[] {
	return rankFoods(foods, query, NEUTRAL, sources).map((item) => item.id);
}

describe("singular", () => {
	it("makes a plural singular: ies to y, oes to o, and a final s dropped unless ss", () => {
		expect(singular("berries")).toBe("berry");
		expect(singular("tomatoes")).toBe("tomato");
		expect(singular("eggs")).toBe("egg");
		expect(singular("oranges")).toBe("orange");
		expect(singular("fries")).toBe("fry");
	});

	it("leaves a word that is not a plural, and one ending in ss, as it is", () => {
		expect(singular("glass")).toBe("glass");
		expect(singular("rice")).toBe("rice");
		expect(singular("banana")).toBe("banana");
	});
});

describe("words", () => {
	it("lowercases, splits on spaces, commas and quotes, and keeps only letters and digits", () => {
		expect(words("Bread, white, toasted")).toEqual(["bread", "white", "toasted"]);
		expect(words('Bread, banana, "homestyle"')).toEqual(["bread", "banana", "homestyle"]);
		expect(words("Milk, 2%")).toEqual(["milk", "2"]);
		expect(words("McDONALD'S, Hamburger")).toEqual(["mcdonald", "hamburger"]);
	});

	it("gives the singular of each word, so a plural and a singular match", () => {
		expect(words("Eggs, Grade A")).toEqual(["egg", "grade", "a"]);
		expect(words("tomatoes")).toEqual(words("Tomato"));
	});

	it("is empty for a text with no letters or digits", () => {
		expect(words("...,  ,")).toEqual([]);
		expect(words("")).toEqual([]);
	});
});

describe("queryWords", () => {
	it("replaces a synonym by its words", () => {
		expect(queryWords("toast", SYNONYMS)).toEqual(["bread", "white", "toasted"]);
		expect(queryWords("porridge", SYNONYMS)).toEqual(["oatmeal"]);
	});

	it("matches a synonym key in its singular form, so fries is replaced too", () => {
		expect(queryWords("fries", SYNONYMS)).toEqual(["french", "fry"]);
		expect(queryWords("fry", SYNONYMS)).toEqual(["french", "fry"]);
	});

	it("keeps the other words, and keeps each word once", () => {
		expect(queryWords("toast bread", SYNONYMS)).toEqual(["bread", "white", "toasted"]);
		expect(queryWords("rice cakes", SYNONYMS)).toEqual(["rice", "cake"]);
	});

	it("is empty for a query with no words", () => {
		expect(queryWords(" ,; ", SYNONYMS)).toEqual([]);
	});
});

describe("a brand in the ranking", () => {
	it("puts a brand after a plain food when nothing else tells them apart", () => {
		// Both first segments miss the query, and each name has one other word: only the brand rule decides.
		const foods = [food(1, "WENDY'S, french fries", 300, "sr_legacy"), food(2, "Potato, french fries", 300, "fndds")];
		expect(ids(foods, ["french", "fry"])).toEqual([2, 1]);
	});
});

describe("isBrand", () => {
	it("is true for a first segment that is at least 70% capitals", () => {
		expect(isBrand("BURGER KING, Hamburger")).toBe(true);
		expect(isBrand("McDONALD'S, Hamburger")).toBe(true);
	});

	it("is false for a first segment in capitals below 70%, or in lower case", () => {
		expect(isBrand("Rice, cooked")).toBe(false);
		expect(isBrand("Rice cakes, plain")).toBe(false);
		expect(isBrand("Hamburger, plain")).toBe(false);
	});

	it("looks only at the text before the first comma", () => {
		expect(isBrand("Hamburger, BURGER KING")).toBe(false);
	});

	it("is false for a name with no letters", () => {
		expect(isBrand("123, 456")).toBe(false);
	});

	it("counts only the letters, not the digits or spaces, against the 70%", () => {
		expect(isBrand("BURGER KING 1234")).toBe(true);
		expect(isBrand("Rice 1234 5678")).toBe(false);
	});

	it("takes exactly 70% of the letters as a brand, and 69% as not", () => {
		expect(isBrand("ABCDEFGhij")).toBe(true);
		expect(isBrand("ABCDEFhijk")).toBe(false);
	});
});

describe("rankFoods", () => {
	it("puts a food with no kcal after every food with kcal, even a better match", () => {
		expect(ids([food(1, "Egg, NFS", null), food(2, "Egg, whole, raw", 143)], ["egg"])).toEqual([2, 1]);
	});

	it("puts a food that misses a query word after one that has them all", () => {
		expect(ids([food(1, "Rice, NFS"), food(2, "Rice, cooked, pearl")], ["rice", "pearl"])).toEqual([2, 1]);
	});

	it("puts a brand after a plain food with the same words", () => {
		expect(ids([food(1, "BURGER KING, Hamburger"), food(2, "Hamburger, plain")], ["hamburger"])).toEqual([2, 1]);
	});

	it("puts a food whose first segment is all query words before one where only some are", () => {
		expect(ids([food(1, "Rice cakes, plain"), food(2, "Rice, cooked, NFS")], ["rice"])).toEqual([2, 1]);
		expect(ids([food(1, "Snacks, rice"), food(2, "Rice cakes, plain")], ["rice"])).toEqual([2, 1]);
	});

	it("puts a first segment with every query word before one where only some are", () => {
		expect(ids([food(1, "Rice, black, red"), food(2, "Rice cakes, plain")], ["rice"])).toEqual([1, 2]);
	});

	it("puts a food with no words before its first segment after one that starts with a query word", () => {
		expect(ids([food(1, ", Rice"), food(2, "Rice, black")], ["rice"])).toEqual([2, 1]);
	});

	it("puts a food with fewer words outside the query and the neutral words first", () => {
		expect(ids([food(1, "Rice, black, raw"), food(2, "Rice, cooked, NFS")], ["rice"])).toEqual([2, 1]);
	});

	it("reads a neutral word given with capitals or a plural as the same word", () => {
		expect(ids([food(1, "Eggs, Grade A, Large, egg yolk"), food(2, "Egg, whole, raw")], ["egg"])).toEqual([2, 1]);
	});

	it("breaks a tie by the source order, then the name length, then the id", () => {
		expect(ids([food(1, "Rice, white", 1, "fndds"), food(2, "Rice, white", 1, "foundation")], ["rice"])).toEqual([2, 1]);
		expect(ids([food(1, "Rice, white, long"), food(2, "Rice, white")], ["rice"])).toEqual([2, 1]);
		expect(ids([food(2, "Rice, white"), food(1, "Rice, white")], ["rice"])).toEqual([1, 2]);
	});

	it("puts a food from a source not in the list last", () => {
		expect(ids([food(1, "Rice, white", 1, "other"), food(2, "Rice, white", 1, "fndds")], ["rice"])).toEqual([2, 1]);
	});

	it("gives the foods back in the order it ranks them, and leaves the input alone", () => {
		const input = [food(1, "Rice, black, raw"), food(2, "Rice, cooked, NFS")];
		const ranked = rankFoods(input, ["rice"], NEUTRAL, SOURCES);
		expect(ranked.map((item) => item.id)).toEqual([2, 1]);
		expect(input.map((item) => item.id)).toEqual([1, 2]);
	});
});

describe("usualName", () => {
	const USUAL = {
		chicken: "Chicken, broilers or fryers, breast, meat only, cooked, roasted",
		"Salad": "Lettuce, salad with assorted vegetables including tomatoes and/or carrots, no dressing",
	};

	it("gives the usual food for a word alone, in any case, plural or with a neutral word", () => {
		expect(usualName("chicken", USUAL, NEUTRAL)).toBe(USUAL.chicken);
		expect(usualName("Chicken", USUAL, NEUTRAL)).toBe(USUAL.chicken);
		expect(usualName("chickens", USUAL, NEUTRAL)).toBe(USUAL.chicken);
		expect(usualName("chicken cooked", USUAL, NEUTRAL)).toBe(USUAL.chicken);
		expect(usualName("salad", USUAL, NEUTRAL)).toBe(USUAL.Salad);
	});

	it("gives undefined when a word other than a neutral one comes with the usual word", () => {
		expect(usualName("chicken soup", USUAL, NEUTRAL)).toBeUndefined();
		expect(usualName("grilled chicken", USUAL, NEUTRAL)).toBeUndefined();
		expect(usualName("chicken breast", USUAL, NEUTRAL)).toBeUndefined();
		expect(usualName("pea salad", USUAL, NEUTRAL)).toBeUndefined();
		expect(usualName("fruit salad", USUAL, NEUTRAL)).toBeUndefined();
	});

	it("gives undefined for a query with no usual word, or no words once neutral words are removed", () => {
		expect(usualName("rice", USUAL, NEUTRAL)).toBeUndefined();
		expect(usualName("cooked", USUAL, NEUTRAL)).toBeUndefined();
		expect(usualName("  ,  ", USUAL, NEUTRAL)).toBeUndefined();
	});

	it("gives undefined when the query shares only some words with a usual key, or a key has no words", () => {
		expect(usualName("chicken pea", { "chicken soup": "Soup" }, NEUTRAL)).toBeUndefined();
		expect(usualName("  ,  ", { "": "Nothing" }, NEUTRAL)).toBeUndefined();
	});

	it("gives undefined when there is no usual table", () => {
		expect(usualName("chicken", {}, NEUTRAL)).toBeUndefined();
	});
});

describe("usualName with usualAlike", () => {
	const NEUTRAL_ON = [...NEUTRAL, "on"];

	it("applies the longest alike phrase first, so oat milk is not cut into oat and milk", () => {
		const alike = { milk: "dairy", "oat milk": "plant milk" };
		const usual = { "oats plant milk": "P", "oats dairy": "D" };
		expect(usualName("oats on oat milk", usual, NEUTRAL_ON, alike)).toBe("P");
		expect(usualName("oats on milk", usual, NEUTRAL_ON, alike)).toBe("D");
	});

	it("tries the longer of two phrases that start at one word first", () => {
		const alike = { oat: "grain", "oat milk": "plant milk" };
		expect(usualName("oats on oat milk", { "oats plant milk": "P" }, NEUTRAL_ON, alike)).toBe("P");
	});

	it("matches an alike phrase in any case, so Porridge at the start of a sentence is oats", () => {
		expect(usualName("Porridge on milk", { "oats milk": "M" }, NEUTRAL_ON, { porridge: "oats" })).toBe("M");
	});

	it("changes only whole words, so milk inside buttermilk is not dairy", () => {
		const alike = { milk: "dairy" };
		const usual = { "oats dairy": "D", "oats buttermilk": "B" };
		expect(usualName("oats buttermilk", usual, NEUTRAL_ON, alike)).toBe("B");
		expect(usualName("oats on milk", usual, NEUTRAL_ON, alike)).toBe("D");
	});
});
