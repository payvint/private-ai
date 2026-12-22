import { describe, expect, it } from "vitest";
import { foodHints } from "../../../src/workflows/food/hints.ts";

describe("the amounts a food message says (ticket 16): an amount, then a unit word or a piece", () => {
	it("reads grams, with or without a space, and the canonical unit for a long word", () => {
		expect(foodHints("150 g rice")).toEqual([{ amount: 150, unit: "g", text: "150 g" }]);
		expect(foodHints("150g chicken")).toEqual([{ amount: 150, unit: "g", text: "150g" }]);
		expect(foodHints("200 grams of oats")).toEqual([{ amount: 200, unit: "g", text: "200 grams" }]);
		expect(foodHints("1 liter milk")).toEqual([{ amount: 1, unit: "l", text: "1 liter" }]);
		expect(foodHints("0.5 kilo potatoes")).toEqual([{ amount: 0.5, unit: "kg", text: "0.5 kilo" }]);
		expect(foodHints("200 ml water")).toEqual([{ amount: 200, unit: "ml", text: "200 ml" }]);
	});

	it("reads a unit of measure: cup, tablespoon, teaspoon, slice", () => {
		expect(foodHints("a cup of rice")).toEqual([{ amount: 1, unit: "cup", text: "a cup" }]);
		expect(foodHints("3 tbsp oil")).toEqual([{ amount: 3, unit: "tbsp", text: "3 tbsp" }]);
		expect(foodHints("2 teaspoons sugar")).toEqual([{ amount: 2, unit: "tsp", text: "2 teaspoons" }]);
		expect(foodHints("Two Slices of bread")).toEqual([{ amount: 2, unit: "slice", text: "Two Slices" }]);
	});

	it("reads any other word after the amount as a piece: '2 eggs' is 2 pieces", () => {
		expect(foodHints("2 eggs and toast")).toEqual([{ amount: 2, unit: "piece", text: "2 eggs" }]);
	});

	it("reads digits as a decimal, with a comma or a fraction, and a number word as its value", () => {
		expect(foodHints("1,5 kg potatoes")).toEqual([{ amount: 1.5, unit: "kg", text: "1,5 kg" }]);
		expect(foodHints("1.25 kg flour")).toEqual([{ amount: 1.25, unit: "kg", text: "1.25 kg" }]);
		expect(foodHints("1/2 avocado")).toEqual([{ amount: 0.5, unit: "piece", text: "1/2 avocado" }]);
		expect(foodHints("1/12 cup oil")).toEqual([{ amount: 1 / 12, unit: "cup", text: "1/12 cup" }]);
		expect(foodHints("10/4 avocado")).toEqual([{ amount: 2.5, unit: "piece", text: "10/4 avocado" }]);
		expect(foodHints("an apple")).toEqual([{ amount: 1, unit: "piece", text: "an apple" }]);
		expect(foodHints("four pieces of cake")).toEqual([{ amount: 4, unit: "piece", text: "four pieces" }]);
		// The piece word of one amount is not read again as an amount: 'a' after 'half' is part of the same piece.
		expect(foodHints("half a banana")).toEqual([{ amount: 0.5, unit: "piece", text: "half a" }]);
	});

	it("reads every amount in the words, in order", () => {
		expect(foodHints("150 g rice, 120 g chicken, 2 eggs")).toEqual([
			{ amount: 150, unit: "g", text: "150 g" },
			{ amount: 120, unit: "g", text: "120 g" },
			{ amount: 2, unit: "piece", text: "2 eggs" },
		]);
	});

	it("skips a number with nothing after it, and reads nothing from words with no amount", () => {
		expect(foodHints("rice 2")).toEqual([]);
		expect(foodHints("")).toEqual([]);
		expect(foodHints("just some rice")).toEqual([]);
	});
});
