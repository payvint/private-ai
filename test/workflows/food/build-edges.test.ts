import { describe, expect, it } from "vitest";
import type { FoodChecked } from "../../../src/workflows/food/check.ts";
import { type BuildInput, buildFoodWrites, type FullMeal, type Match } from "../../../src/workflows/food/build.ts";
import { keptChoice } from "../../../src/workflows/food/match-pick.ts";
import type { MealItem } from "../../../src/store/meals.ts";

const EGG = { foodId: 2001, name: "Egg, whole, raw", per100g: { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7 }, portions: [{ label: "1 medium", grams: 44 }] };
const RICE = { foodId: 2004, name: "Rice, white, cooked", per100g: { kcal: 130, protein: 2.7, fat: 0.3, carbs: 28 }, portions: [{ label: "1 cup", grams: 158 }] };

/** A stored item: 88 g of egg, with its values. */
function stored(over: Partial<MealItem> = {}): MealItem {
	return { foodId: 2001, name: "Egg, whole, raw", words: "2 eggs", grams: 88, lowGrams: 70.4, highGrams: 105.6, kcal: 125.84, protein: 11.09, fat: 8.36, carbs: 0.62, ...over };
}

const SHOWN: Record<number, FullMeal> = { 1: { task: "t-1", at: "2026-12-15T08:00:00.000Z", items: { 1: stored(), 2: stored({ foodId: 2004, name: "Rice, white, cooked", words: "rice", grams: 158, kcal: 205.4, protein: 4.27, fat: 0.47, carbs: 44.24 }) } } };

const log = (over: Partial<Extract<FoodChecked, { do: "log" }>>): FoodChecked => ({ do: "log", food: "egg", quote: "2 eggs", words: "2 eggs", unsure: false, badDay: false, ...over }) as FoodChecked;
const add = (over: Partial<Extract<FoodChecked, { do: "add" }>>): FoodChecked => ({ do: "add", meal: 1, food: "rice", quote: "rice", words: "rice", unsure: false, ...over }) as FoodChecked;
const change = (over: Partial<Extract<FoodChecked, { do: "change" }>>): FoodChecked => ({ do: "change", meal: 1, item: 1, amount: 200, unit: "g", words: "200 g", unsure: false, ...over }) as FoodChecked;
const remove = (over: Partial<Extract<FoodChecked, { do: "remove" }>>): FoodChecked => ({ do: "remove", meal: 1, unsure: false, ...over }) as FoodChecked;

function build(checked: FoodChecked[], matches: Match[] = [], over: Partial<BuildInput> = {}) {
	return buildFoodWrites({ checked, matches, shown: SHOWN, sentAt: "2026-12-15T10:00:00.000Z", defaultOf: () => undefined, foodOf: (id) => [EGG, RICE].find((food) => food.foodId === id), ...over });
}

describe("the grams of a new item are in the plausible range, edges included", () => {
	it("one gram and two thousand grams are kept; below one or above two thousand are dropped", () => {
		const keep = (grams: number) => build([log({ food: "rice", amount: grams, unit: "g", words: `rice ${grams} g` })], [RICE]).writes.length;
		expect(keep(1)).toBe(1);
		expect(keep(2000)).toBe(1);
		expect(keep(0.5)).toBe(0);
		expect(keep(2001)).toBe(0);
	});
});

describe("the matches and the items that are not found", () => {
	it("a log or add with no match at all is not found; an add that is not found counts as not found", () => {
		expect(build([log({})], []).notFound).toEqual(["2 eggs"]);
		expect(build([log({})], [null]).notFound).toEqual(["2 eggs"]);
		const result = build([log({ food: "pizza", words: "pizza" }), add({ food: "pizza", words: "pizza" })], [{ notFound: true }, { notFound: true }]);
		expect(result.allNotFound).toBe(true);
		expect(result.notFound).toEqual(["pizza", "pizza"]);
		expect(result.writes).toEqual([]);
	});

	it("an add that is not found alone is all not found, and a found add is not", () => {
		expect(build([add({ food: "pizza", words: "pizza" })], [{ notFound: true }]).allNotFound).toBe(true);
		expect(build([add({})], [RICE]).allNotFound).toBe(false);
	});

	it("a log and an add that are both not found are all not found together", () => {
		const result = build([log({ food: "pizza", words: "pizza" }), add({ food: "pizza", words: "pizza" })], [{ notFound: true }, { notFound: true }]);
		expect(result.allNotFound).toBe(true);
	});
});

describe("the adds, the changes and the removals fold into one meal", () => {
	it("an unsure add asks to confirm; an add out of range adds nothing", () => {
		expect(build([add({ unsure: true })], [RICE]).question).toEqual({ kind: "confirm", items: ["rice (158 g)"] });
		expect(build([add({ food: "rice", amount: 5000, unit: "g", words: "rice" })], [RICE]).writes).toEqual([]);
	});

	it("two adds keep all their items, numbered after the meal's own", () => {
		const result = build([add({ words: "rice" }), add({ food: "egg", words: "egg", amount: undefined })], [RICE, EGG]);
		const write = result.writes[0];
		expect(write?.do === "edit" ? write.items?.map((item) => item.foodId) : []).toEqual([2001, 2004, 2004, 2001]);
	});

	it("an unsure change beside a sure one still asks, and an unsure removal asks too", () => {
		const changes = build([change({}), change({ item: 2, amount: 100, words: "100 g", unsure: true })]);
		expect(changes.question).toEqual({ kind: "confirm", items: ["2 eggs (200 g)", "rice (100 g)"] });
		const removal = build([remove({ item: 2, unsure: true })]);
		expect(removal.question?.kind).toBe("confirm");
	});

	it("a removal of an item that is gone is skipped, so removing one item twice removes it once", () => {
		const result = build([remove({ item: 2 }), remove({ item: 2 })]);
		expect(result.writes[0]).toMatchObject({ kind: "removedItem" });
		expect(result.writes[0]?.do === "edit" ? result.writes[0].removed : []).toEqual(["rice"]);
	});

	it("a change of an item that is gone changes nothing; a change of a meal not shown writes nothing", () => {
		expect(build([remove({ item: 1 }), change({ item: 1 })]).writes[0]?.do === "edit" ? "edit" : "none").toBe("edit");
		expect(build([change({ meal: 9 })]).writes).toEqual([]);
	});

	it("a change with no food found for it uses the default of 240 grams per cup, and the item's own portion when found", () => {
		const cupOnly = build([change({ amount: 1, unit: "cup", words: "1 cup" })], [], { foodOf: () => undefined });
		const write = cupOnly.writes[0];
		expect(write?.do === "edit" ? write.items?.[0]?.grams : 0).toBe(240);
		const withPortion = build([change({ item: 2, amount: 1, unit: "cup", words: "1 cup" })], [], { foodOf: () => RICE });
		const rice = withPortion.writes[0];
		expect(rice?.do === "edit" ? rice.items?.[1]?.grams : 0).toBe(158);
	});

	it("a change of an item with no calories keeps the calories empty", () => {
		const shown: Record<number, FullMeal> = { 1: { task: "t-1", at: "2026-12-15T08:00:00.000Z", items: { 1: stored({ kcal: null, protein: null, fat: null, carbs: null }) } } };
		const result = build([change({ item: 1, amount: 100, unit: "g", words: "100 g" })], [], { shown });
		const write = result.writes[0];
		expect(write?.do === "edit" ? write.items?.[0]?.kcal : 1).toBeNull();
	});

	it("a removal of another meal beside an add to this one is dropped, and a change finds its meal when a log is not found", () => {
		const other = build([add({ words: "rice" }), remove({ meal: 2, item: 1 })], [RICE]);
		expect(other.writes[0]?.do === "edit" ? other.writes[0].removed : ["x"]).toEqual([]);
		const afterLog = build([log({ food: "pizza", words: "pizza" }), change({ item: 1, amount: 200, unit: "g", words: "200 g" })], [{ notFound: true }]);
		expect(afterLog.writes[0]).toMatchObject({ do: "edit", kind: "updated", mealTask: "t-1" });
	});

	it("an edit of a meal shown in the edit's own target: with no meal target, nothing", () => {
		expect(build([]).writes).toEqual([]);
		expect(build([{ do: "none", why: "model_none" }]).writes).toEqual([]);
	});
});

describe("the choice of a candidate, at its edges", () => {
	it("the last candidate is a choice, and a choice past the last is not", () => {
		expect(keptChoice({ choices: [{ item: 1, choice: 3 }] }, 1, 3)).toBe(2);
		expect(keptChoice({ choices: [{ item: 1, choice: 4 }] }, 1, 3)).toBeUndefined();
	});
});
