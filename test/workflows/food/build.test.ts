import { describe, expect, it } from "vitest";
import type { FoodChecked } from "../../../src/workflows/food/check.ts";
import { buildFoodWrites, type FullMeal, type Match } from "../../../src/workflows/food/build.ts";
import type { MealItem } from "../../../src/store/meals.ts";

const EGG = { foodId: 2001, name: "Egg, whole, raw", per100g: { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7 }, portions: [{ label: "1 large", grams: 50 }, { label: "1 medium", grams: 44 }] };
const TOAST = { foodId: 2003, name: "Bread, toasted, white", per100g: { kcal: 271, protein: 9.5, fat: 3.5, carbs: 50 }, portions: [{ label: "1 slice", grams: 28 }] };
const RICE = { foodId: 2004, name: "Rice, white, cooked", per100g: { kcal: 130, protein: 2.7, fat: 0.3, carbs: 28 }, portions: [{ label: "1 cup", grams: 158 }] };
const SENT = "2026-12-15T10:00:00.000Z";
const MEAL_AT = "2026-12-15T08:00:00.000Z";

/** A stored item of a meal: 88 g of egg, with its values for those grams. */
function stored(over: Partial<MealItem> = {}): MealItem {
	return { foodId: 2001, name: "Egg, whole, raw", words: "2 eggs", grams: 88, lowGrams: 70.4, highGrams: 105.6, kcal: 125.84, protein: 11.09, fat: 8.36, carbs: 0.62, ...over };
}

/** A shown meal: task t-1 with two items, 2 eggs and toast. */
const SHOWN: Record<number, FullMeal> = {
	1: {
		task: "t-1",
		at: MEAL_AT,
		items: {
			1: stored(),
			2: stored({ foodId: 2003, name: "Bread, toasted, white", words: "toast", grams: 28, lowGrams: 22.4, highGrams: 33.6, kcal: 75.88, protein: 2.66, fat: 0.98, carbs: 14 }),
		},
	},
};

/** A checked log of a food, sure and on the message's own day. */
const log = (over: Partial<Extract<FoodChecked, { do: "log" }>>): FoodChecked => ({ do: "log", food: "egg", quote: "2 eggs", words: "2 eggs", unsure: false, badDay: false, ...over }) as FoodChecked;

/** Builds the writes for the checked actions, with the matches by index. Foods are looked up in the three test foods. */
function build(checked: FoodChecked[], matches: Match[] = [], shown = SHOWN) {
	return buildFoodWrites({
		checked,
		matches,
		shown,
		sentAt: SENT,
		defaultOf: () => undefined,
		foodOf: (id) => [EGG, TOAST, RICE].find((food) => food.foodId === id),
	});
}

describe("a log makes one meal, from the foods found", () => {
	it("two eggs and toast: the eggs take the medium portion and the toast the only slice", () => {
		const result = build([log({ amount: 2, words: "2 eggs" }), log({ food: "toast", words: "toast" })], [EGG, TOAST]);
		expect(result.question).toBeNull();
		expect(result.writes).toHaveLength(1);
		const [write] = result.writes;
		expect(write).toMatchObject({ do: "log", at: SENT });
		const items = write?.do === "log" ? write.items : [];
		expect(items[0]).toMatchObject({ foodId: 2001, words: "2 eggs", grams: 88 });
		expect(items[0]?.lowGrams).toBeCloseTo(70.4);
		expect(items[0]?.highGrams).toBeCloseTo(105.6);
		expect(items[0]?.kcal).toBeCloseTo(125.84);
		expect(items[1]).toMatchObject({ foodId: 2003, words: "toast", grams: 28 });
	});

	it("written grams are exact, with the written range", () => {
		const result = build([log({ food: "rice", amount: 150, unit: "g", words: "rice 150 g" })], [RICE]);
		const write = result.writes[0];
		expect(write?.do === "log" ? write.items[0] : undefined).toMatchObject({ grams: 150 });
		expect(write?.do === "log" ? write.items[0]?.lowGrams : 0).toBeCloseTo(142.5);
		expect(write?.do === "log" ? write.items[0]?.highGrams : 0).toBeCloseTo(157.5);
	});

	it("a food not found is asked about with the rest, and the rest is the write", () => {
		const result = build([log({ amount: 2, words: "2 eggs" }), log({ food: "toast", words: "toast" })], [EGG, { notFound: true }]);
		expect(result.question).toEqual({ kind: "not_found", missing: ["toast"] });
		expect(result.writes[0]).toMatchObject({ do: "log" });
		expect(result.notFound).toEqual(["toast"]);
		expect(result.allNotFound).toBe(false);
	});

	it("every food not found writes nothing and asks nothing", () => {
		const result = build([log({ food: "toast", words: "toast" })], [{ notFound: true }]);
		expect(result).toMatchObject({ writes: [], question: null, allNotFound: true, notFound: ["toast"] });
	});

	it("an item out of the plausible range is dropped, and so is a log with no item left", () => {
		const result = build([log({ food: "rice", amount: 5000, unit: "g", words: "rice 5000 g" })], [RICE]);
		expect(result).toMatchObject({ writes: [], question: null, allNotFound: false });
	});

	it("an unsure log asks to confirm, and holds the write", () => {
		const result = build([log({ amount: 2, words: "2 eggs", unsure: true })], [EGG]);
		expect(result.question).toEqual({ kind: "confirm", items: ["2 eggs (88 g)"] });
		expect(result.writes).toHaveLength(1);
	});

	it("a log whose day is not clear asks for the day, and keeps the message's time", () => {
		const result = build([log({ amount: 2, words: "2 eggs", badDay: true })], [EGG]);
		expect(result.question).toEqual({ kind: "day", words: "2 eggs" });
		expect(result.writes[0]).toMatchObject({ do: "log", at: SENT });
	});
});

describe("an add, a change or a removal edits one meal", () => {
	it("an add keeps the old items and adds the new one, with the meal's time", () => {
		const result = build([{ do: "add", meal: 1, food: "rice", quote: "rice", words: "rice", unsure: false }], [RICE]);
		const [write] = result.writes;
		expect(write).toMatchObject({ do: "edit", kind: "updated", mealTask: "t-1", at: MEAL_AT });
		const items = write?.do === "edit" ? write.items ?? [] : [];
		expect(items.map((item) => item.foodId)).toEqual([2001, 2003, 2004]);
		expect(write?.do === "edit" ? write.changed.map((item) => item.name) : []).toEqual(["Rice, white, cooked"]);
	});

	it("a change of grams replaces the item's grams, scales its values, and sets the food's default", () => {
		const result = build([{ do: "change", meal: 1, item: 1, amount: 200, unit: "g", words: "200 g", unsure: false }]);
		const [write] = result.writes;
		const items = write?.do === "edit" ? write.items ?? [] : [];
		expect(items[0]).toMatchObject({ foodId: 2001, grams: 200 });
		expect(items[0]?.kcal).toBeCloseTo(125.84 * (200 / 88));
		expect(write?.do === "edit" ? write.defaults : []).toEqual([{ foodId: 2001, grams: 200 }]);
	});

	it("a change in unsure asks to confirm the changed item", () => {
		const result = build([{ do: "change", meal: 1, item: 2, amount: 40, unit: "g", words: "toast 40 g", unsure: true }]);
		expect(result.question).toEqual({ kind: "confirm", items: ["toast (40 g)"] });
	});

	it("a change out of range writes nothing", () => {
		expect(build([{ do: "change", meal: 1, item: 1, amount: 5000, unit: "g", words: "5000 g", unsure: false }]).writes).toEqual([]);
	});

	it("two changes in one message are folded into one write", () => {
		const result = build([
			{ do: "change", meal: 1, item: 1, amount: 200, unit: "g", words: "200 g", unsure: false },
			{ do: "change", meal: 1, item: 2, amount: 40, unit: "g", words: "40 g", unsure: false },
		]);
		expect(result.writes).toHaveLength(1);
		const write = result.writes[0];
		expect(write?.do === "edit" ? write.items?.map((item) => item.grams) : []).toEqual([200, 40]);
	});

	it("a remove of one item keeps the others; a remove of every item removes the meal's items", () => {
		const one = build([{ do: "remove", meal: 1, item: 2, unsure: false }]);
		expect(one.writes[0]).toMatchObject({ do: "edit", kind: "removedItem", items: [expect.objectContaining({ foodId: 2001 })] });
		expect(one.writes[0]?.do === "edit" ? one.writes[0].removed : []).toEqual(["toast"]);
		const all = build([
			{ do: "remove", meal: 1, item: 1, unsure: false },
			{ do: "remove", meal: 1, item: 2, unsure: false },
		]);
		expect(all.writes[0]).toMatchObject({ do: "edit", kind: "removedItem", items: null });
	});

	it("a remove of the meal removes it", () => {
		const result = build([{ do: "remove", meal: 1, unsure: false }]);
		expect(result.writes[0]).toMatchObject({ do: "edit", kind: "removedMeal", mealTask: "t-1", items: null });
	});

	it("a log beside an add keeps the log only, and an edit of another meal is dropped", () => {
		const result = build([log({ amount: 2, words: "2 eggs" }), { do: "add", meal: 1, food: "rice", quote: "rice", words: "rice", unsure: false }], [EGG, RICE]);
		expect(result.writes).toHaveLength(1);
		expect(result.writes[0]).toMatchObject({ do: "log" });
		const other = build([
			{ do: "add", meal: 1, food: "rice", quote: "rice", words: "rice", unsure: false },
			{ do: "change", meal: 2, item: 1, amount: 200, unit: "g", words: "200 g", unsure: false },
		], [RICE]);
		expect(other.writes[0]?.do === "edit" ? other.writes[0].changed.map((item) => item.foodId) : []).toEqual([2004]);
	});

	it("an edit that changes nothing writes nothing", () => {
		expect(build([{ do: "change", meal: 1, item: 9, amount: 200, unit: "g", words: "200 g", unsure: false }]).writes).toEqual([]);
		expect(build([{ do: "add", meal: 1, food: "rice", quote: "rice", words: "rice", unsure: false }], [{ notFound: true }]).writes).toEqual([]);
	});
});
