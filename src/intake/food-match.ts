/**
 * The food match's pure parts (ticket 16, round 2a): the search words of an item, and which of the candidates the model chose. Code
 * keeps a choice only when it is the number of one of the candidates shown for that item (1 to the count); 0, a number past the
 * candidates, a fraction, or an item the model was not asked about keeps none, and the item is then not found. This file is pure.
 */
import type { FoodModelMatch } from "./food-schema.ts";

/** The words the food list is searched with: the food, then its state when the item has one ("egg boiled"). */
export function queryOf(food: string, state?: string): string {
	return state === undefined || state === "" ? food : `${food} ${state}`;
}

/** The index of the candidate the model chose for an item, or undefined when no candidate of the `count` shown is kept. */
export function keptChoice(model: FoodModelMatch | undefined, item: number, count: number): number | undefined {
	const choice = model?.choices.find((found) => found.item === item)?.choice;
	if (choice === undefined || !Number.isInteger(choice) || choice < 1 || choice > count) return undefined;
	return choice - 1;
}
