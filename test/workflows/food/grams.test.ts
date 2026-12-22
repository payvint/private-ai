import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { gramsOf } from "../../../src/workflows/food/grams.ts";

const PORTIONS = [
	{ label: "1 small", grams: 80 },
	{ label: "1 medium", grams: 120 },
	{ label: "1 cup, chopped", grams: 130 },
	{ label: "2 slices", grams: 60 },
	{ label: "Quantity not specified", grams: 100 },
];

/** The grams with the range, close enough for the float arithmetic of a share. */
function check(result: ReturnType<typeof gramsOf>, grams: number, low: number, high: number, source: string) {
	expect(result.grams).toBeCloseTo(grams, 6);
	expect(result.low).toBeCloseTo(low, 6);
	expect(result.high).toBeCloseTo(high, 6);
	expect(result.source).toBe(source);
}

describe("the grams of an item (ticket 16): what you wrote, else your default, a portion, or a default", () => {
	it("a written amount in grams, kilograms, millilitres or litres is exact: a 5 % range", () => {
		check(gramsOf({ amount: 150, unit: "g" }, PORTIONS, 999), 150, 142.5, 157.5, "written");
		check(gramsOf({ amount: 1.5, unit: "kg" }, PORTIONS, undefined), 1500, 1425, 1575, "written");
		check(gramsOf({ amount: 200, unit: "ml" }, PORTIONS, undefined), 200, 190, 210, "written");
		check(gramsOf({ amount: 0.5, unit: "l" }, PORTIONS, undefined), 500, 475, 525, "written");
	});

	it("with no amount and no unit, your default for the food is used, with its 10 % range", () => {
		check(gramsOf({}, PORTIONS, 140), 140, 126, 154, "yours");
	});

	it("with no amount and no unit and no default, the usual portion (30 %), else the first portion (20 %), else a serving (40 %)", () => {
		check(gramsOf({}, PORTIONS, undefined), 100, 70, 130, "usual");
		check(gramsOf({}, [{ label: "1 medium", grams: 120 }], undefined), 120, 96, 144, "portion");
		check(gramsOf({}, [], undefined), 150, 90, 210, "default");
	});

	it("a piece takes the first portion whose label has a piece word, in the order of the words, times the amount", () => {
		// 'medium' is before 'small' in the word list, so the medium portion counts, though 'small' comes first in the list here.
		check(gramsOf({ amount: 2, unit: "piece" }, PORTIONS, 60), 240, 192, 288, "portion");
	});

	it("a piece with no piece portion takes your default times the amount, then the usual portion, then a default piece", () => {
		const plain = [{ label: "Quantity not specified", grams: 100 }];
		check(gramsOf({ amount: 2, unit: "piece" }, [], 60), 120, 108, 132, "yours");
		check(gramsOf({ amount: 3, unit: "piece" }, plain, undefined), 300, 210, 390, "usual");
		check(gramsOf({ amount: 2, unit: "piece" }, [], undefined), 200, 120, 280, "default");
	});

	it("an amount with no unit word is the piece rule, and a piece with no amount counts as one", () => {
		check(gramsOf({ amount: 2 }, PORTIONS, undefined), 240, 192, 288, "portion");
		check(gramsOf({ unit: "piece" }, PORTIONS, undefined), 120, 96, 144, "portion");
	});

	it("a cup, spoon or slice takes the portion with its word, per the label's leading number, times the amount", () => {
		check(gramsOf({ amount: 1.5, unit: "cup" }, PORTIONS, undefined), 195, 156, 234, "portion");
		// '2 slices' is 60 g, so one slice is 30 g, and two slices are 60 g.
		check(gramsOf({ amount: 2, unit: "slice" }, PORTIONS, undefined), 60, 48, 72, "portion");
	});

	it("a cup, spoon or slice with no portion takes the default for that unit, times the amount", () => {
		check(gramsOf({ amount: 2, unit: "tbsp" }, [], undefined), 30, 18, 42, "default");
		check(gramsOf({ amount: 1, unit: "tsp" }, [], undefined), 5, 3, 7, "default");
		check(gramsOf({ amount: 1, unit: "cup" }, [], undefined), 240, 144, 336, "default");
	});

	it("the leading number of a label counts whole or decimal, and a label with no leading number is one piece", () => {
		check(gramsOf({ amount: 1, unit: "slice" }, [{ label: "10 slices", grams: 300 }], undefined), 30, 24, 36, "portion");
		check(gramsOf({ amount: 1, unit: "slice" }, [{ label: "2.25 slices", grams: 90 }], undefined), 40, 32, 48, "portion");
		check(gramsOf({ amount: 2, unit: "slice" }, [{ label: "thin slice 25 g", grams: 25 }], undefined), 50, 40, 60, "portion");
	});

	it("millilitres and litres use the density in config", () => {
		const before = CONFIG.food.mlDensity;
		CONFIG.food.mlDensity = 2;
		try {
			check(gramsOf({ amount: 200, unit: "ml" }, PORTIONS, undefined), 400, 380, 420, "written");
		} finally {
			CONFIG.food.mlDensity = before;
		}
	});
});
