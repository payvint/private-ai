/**
 * The nutrients of the food items and the meal (ticket 16). Code adds them: no model adds a number. The kilocalories of a meal have a
 * range, from each item's low and high grams. An item with no kilocalories counts 0 and is reported as missing. This file is pure.
 */
import { CONFIG } from "../../config.ts";
import type { MealItem } from "../../store/meals.ts";

/** A food's nutrients per 100 g, as the database has them (NULL when it has none). */
export interface Per100g {
	kcal: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
	fiber?: number | null;
}

/** The nutrients of some grams of a food. */
export interface Values {
	kcal: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
}

/** The nutrients for `grams` of a food, from its values per 100 g. A null value stays null. */
export function itemValues(per100g: Per100g, grams: number): Values {
	const scale = (value: number | null) => (value === null ? null : (value * grams) / 100);
	return { kcal: scale(per100g.kcal), protein: scale(per100g.protein), fat: scale(per100g.fat), carbs: scale(per100g.carbs) };
}

/** The meal's kilocalories and protein: `kcal` is the middle, `low` and `high` its range, and `missing` the items with no kilocalories. */
export function mealTotal(items: readonly MealItem[]): { kcal: number; low: number; high: number; protein: number; missing: number } {
	let kcal = 0;
	let low = 0;
	let high = 0;
	let protein = 0;
	let missing = 0;
	for (const item of items) {
		if (item.kcal === null) {
			missing += 1;
		} else {
			const perGram = item.kcal / item.grams;
			kcal += item.kcal;
			low += perGram * item.lowGrams;
			high += perGram * item.highGrams;
		}
		protein += item.protein ?? 0;
	}
	return { kcal, low, high, protein, missing };
}

/** A kilocalorie value, rounded to the step in config (`food.kcalStep`). */
export function roundKcal(value: number): number {
	const step = CONFIG.food.kcalStep;
	return Math.round(value / step) * step;
}

/** A value in grams, rounded to a whole gram. */
export function roundGrams(value: number): number {
	return Math.round(value);
}
