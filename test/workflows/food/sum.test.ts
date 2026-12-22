import { describe, expect, it } from "vitest";
import { itemValues, mealTotal, roundGrams, roundKcal } from "../../../src/workflows/food/sum.ts";
import type { MealItem } from "../../../src/store/meals.ts";

function item(name: string, grams: number, kcal: number | null, protein: number | null): MealItem {
	return {
		foodId: 1,
		name,
		words: name.toLowerCase(),
		grams,
		lowGrams: grams * 0.95,
		highGrams: grams * 1.05,
		kcal,
		protein,
		fat: null,
		carbs: null,
	};
}

describe("the nutrients of a meal (ticket 16): code adds them, never a model", () => {
	it("itemValues takes the per-100 g values to the grams, and a null stays null", () => {
		expect(itemValues({ kcal: 200, protein: 10, fat: 5, carbs: 30, fiber: 2 }, 150)).toEqual({
			kcal: 300,
			protein: 15,
			fat: 7.5,
			carbs: 45,
		});
		expect(itemValues({ kcal: null, protein: 10, fat: null, carbs: 30, fiber: null }, 50)).toEqual({
			kcal: null,
			protein: 5,
			fat: null,
			carbs: 15,
		});
	});

	it("mealTotal adds the kilocalories with their range, and counts an item with no kilocalories as 0 and as missing", () => {
		const total = mealTotal([item("Rice", 150, 300, 4), item("Egg", 100, null, 12)]);
		expect(total.kcal).toBeCloseTo(300, 6);
		expect(total.low).toBeCloseTo(285, 6);
		expect(total.high).toBeCloseTo(315, 6);
		expect(total.protein).toBeCloseTo(16, 6);
		expect(total.missing).toBe(1);
	});

	it("mealTotal of no items is zero, with nothing missing", () => {
		expect(mealTotal([])).toEqual({ kcal: 0, low: 0, high: 0, protein: 0, missing: 0 });
	});

	it("roundKcal rounds to the step in config (10 kcal), and roundGrams to a whole gram", () => {
		expect(roundKcal(346)).toBe(350);
		expect(roundKcal(344)).toBe(340);
		expect(roundKcal(0)).toBe(0);
		expect(roundGrams(12.4)).toBe(12);
		expect(roundGrams(12.5)).toBe(13);
	});
});
