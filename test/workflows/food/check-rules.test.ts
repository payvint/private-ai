import { describe, expect, it } from "vitest";
import { type FoodFacts, checkFoodActions } from "../../../src/workflows/food/check.ts";
import type { FoodModelAction } from "../../../src/workflows/food/schema.ts";

/** Facts for a message of Tuesday 15 Dec 2026 at 10:00 UTC, with meal 1 (two items) shown. */
function facts(over: Partial<FoodFacts> = {}): FoodFacts {
	return {
		message: "2 eggs and toast",
		words: "2 eggs and toast",
		meals: { 1: { task: "t-1", at: "2026-12-15T08:00:00.000Z", items: { 1: { foodId: 2001, grams: 88, words: "egg" }, 2: { foodId: 2003, grams: 28, words: "toast" } } } },
		sentAt: "2026-12-15T10:00:00.000Z",
		zone: "UTC",
		...over,
	};
}

const act = (fields: Partial<FoodModelAction> & Pick<FoodModelAction, "action" | "quote">): FoodModelAction => ({ sure: true, ...fields }) as FoodModelAction;
const one = (action: FoodModelAction, over: Partial<FoodFacts> = {}) => checkFoodActions([action], facts(over))[0];

describe("the quote and the words, exactly", () => {
	it("a quote with extra spaces, capitals or an extra space in it is yours, and the item is labelled by its food", () => {
		expect(one(act({ action: "log", food: "egg", amount: 2, quote: "  2 eggs  " }))).toStrictEqual({ do: "log", food: "egg", quote: "  2 eggs  ", amount: 2, words: "egg", unsure: false, badDay: false });
		expect(one(act({ action: "log", food: "egg", amount: 2, quote: "2  EGGS" }))).toMatchObject({ do: "log" });
	});

	it("a quote with its spaces taken out is not the words, so it is not yours", () => {
		expect(one(act({ action: "log", food: "egg", amount: 2, quote: "2eggs" }))).toStrictEqual({ do: "none", why: "quote_not_yours" });
	});

	it("an empty quote is not yours, even though every text contains it", () => {
		expect(one(act({ action: "log", food: "egg", quote: "" }))).toStrictEqual({ do: "none", why: "quote_not_yours" });
	});

	it("a quote in your whole message is yours, though the part's words lack it", () => {
		expect(one(act({ action: "log", food: "egg", amount: 2, quote: "2 eggs" }), { words: "toast" })).toMatchObject({ do: "log" });
	});
});

describe("the food, the amount and the unit, exactly", () => {
	it("a food name is kept trimmed, and a food with no name at all is none", () => {
		expect(one(act({ action: "log", food: " egg ", amount: 2, quote: "2 eggs" }))).toMatchObject({ do: "log", food: "egg" });
		expect(one(act({ action: "log", quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "no_food" });
		expect(one(act({ action: "log", food: "  ", amount: 2, quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "no_food" });
	});

	it("a millilitre or litre with no amount needs one, and a cup with no amount does not", () => {
		expect(one(act({ action: "log", food: "milk", unit: "ml", quote: "milk" }), { message: "milk", words: "milk" })).toStrictEqual({ do: "none", why: "no_amount" });
		expect(one(act({ action: "log", food: "rice", unit: "cup", quote: "rice" }), { message: "rice", words: "rice" })).toStrictEqual({ do: "log", food: "rice", quote: "rice", unit: "cup", words: "rice", unsure: false, badDay: false });
	});

	it("a state is kept trimmed, and a blank state is no state", () => {
		expect(one(act({ action: "log", food: "egg", amount: 2, state: " boiled ", quote: "2 eggs" }))).toMatchObject({ state: "boiled" });
		expect(one(act({ action: "log", food: "egg", amount: 2, state: "   ", quote: "2 eggs" }))).toStrictEqual({ do: "log", food: "egg", quote: "2 eggs", amount: 2, words: "egg", unsure: false, badDay: false });
	});
});

describe("a day, exactly", () => {
	it("a blank day is no day, and a day in your words gives the message's own day no time", () => {
		expect(one(act({ action: "log", food: "egg", amount: 2, quote: "2 eggs", day: "   " }))).toStrictEqual({ do: "log", food: "egg", quote: "2 eggs", amount: 2, words: "egg", unsure: false, badDay: false });
		expect(one(act({ action: "log", food: "egg", amount: 2, quote: "2 eggs", day: "today" }), { message: "2 eggs today", words: "2 eggs today" })).toStrictEqual({
			do: "log",
			food: "egg",
			quote: "2 eggs",
			amount: 2,
			words: "egg",
			unsure: false,
			badDay: false,
		});
	});

	it("a day that is not readable keeps the day words for the question", () => {
		expect(one(act({ action: "log", food: "pasta", quote: "pasta", day: "blarg" }), { message: "pasta blarg", words: "pasta blarg" })).toStrictEqual({
			do: "log",
			food: "pasta", quote: "pasta",
			words: "pasta",
			unsure: false,
			badDay: true,
			day: "blarg",
		});
	});

	it("a bad-day log beside a normal log is two days", () => {
		const both = checkFoodActions(
			[act({ action: "log", food: "egg", amount: 2, quote: "2 eggs" }), act({ action: "log", food: "pasta", quote: "pasta", day: "blarg" })],
			facts({ message: "2 eggs, pasta blarg", words: "2 eggs, pasta blarg" }),
		);
		expect(both[1]).toStrictEqual({ do: "none", why: "two_days" });
	});
});

describe("the meals and items, exactly", () => {
	it("an add, a change or a removal with no meal number is none: no meal", () => {
		expect(one(act({ action: "add", food: "egg", amount: 2, quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "no_meal" });
		expect(one(act({ action: "change", item: 1, amount: 2, quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "no_meal" });
		expect(one(act({ action: "remove", item: 1, quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "no_meal" });
	});

	it("an add to a shown meal, with a food not in the quote, is none for that food, not an add", () => {
		expect(one(act({ action: "add", meal: 1, food: "banana", quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "food_not_in_quote" });
	});

	it("an unsure add is unsure, and carries its amount and unit", () => {
		expect(one(act({ action: "add", meal: 1, food: "rice", amount: 150, unit: "g", quote: "rice 150 g", sure: false }), { message: "rice 150 g", words: "rice 150 g" })).toStrictEqual({
			do: "add",
			meal: 1,
			food: "rice", quote: "rice 150 g",
			amount: 150,
			unit: "g",
			words: "rice",
			unsure: true,
		});
	});

	it("a change with no amount is none, and a change with no unit has none", () => {
		expect(one(act({ action: "change", meal: 1, item: 1, quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "amount_not_yours" });
		expect(one(act({ action: "change", meal: 1, item: 1, amount: 2, quote: "2 eggs", sure: false }))).toStrictEqual({
			do: "change",
			meal: 1,
			item: 1,
			amount: 2,
			words: "2 eggs",
			unsure: true,
		});
	});

	it("a removal of a meal is none without a meal, and unsure when the model is", () => {
		expect(one(act({ action: "remove", quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "no_meal" });
		expect(one(act({ action: "remove", meal: 1, quote: "2 eggs", sure: false }))).toStrictEqual({ do: "remove", meal: 1, unsure: true });
		expect(one(act({ action: "remove", meal: 1, item: 9, quote: "2 eggs" }))).toStrictEqual({ do: "none", why: "no_item" });
	});
});

describe("the meal of the adds, and the day of the logs, across actions", () => {
	it("two adds to one meal are both kept, and a log beside an add is kept", () => {
		const two = checkFoodActions(
			[act({ action: "add", meal: 1, food: "rice", quote: "rice" }), act({ action: "add", meal: 1, food: "pasta", quote: "pasta" })],
			facts({ message: "rice and pasta", words: "rice and pasta" }),
		);
		expect(two.map((item) => item.do)).toEqual(["add", "add"]);
		const mixed = checkFoodActions(
			[act({ action: "log", food: "rice", quote: "rice" }), act({ action: "add", meal: 1, food: "pasta", quote: "pasta" })],
			facts({ message: "rice and pasta", words: "rice and pasta" }),
		);
		expect(mixed.map((item) => item.do)).toEqual(["log", "add"]);
	});

	it("a change of a meal, then an add to another meal, is a meal of its own: the add is kept", () => {
		const both = checkFoodActions(
			[act({ action: "change", meal: 1, item: 1, amount: 2, quote: "2 eggs" }), act({ action: "add", meal: 2, food: "rice", quote: "rice" })],
			facts({ message: "2 eggs, rice", words: "2 eggs, rice", meals: { ...facts().meals, 2: { task: "t-2", at: "2026-12-14T08:00:00.000Z", items: {} } } }),
		);
		expect(both.map((item) => item.do)).toEqual(["change", "add"]);
	});

	it("an add beside a log on another day is kept: a log's day counts only logs", () => {
		const both = checkFoodActions(
			[act({ action: "add", meal: 1, food: "rice", quote: "rice" }), act({ action: "log", food: "pasta", quote: "pasta", day: "yesterday" })],
			facts({ message: "rice, pasta yesterday", words: "rice, pasta yesterday" }),
		);
		expect(both.map((item) => item.do)).toEqual(["add", "log"]);
	});
});
