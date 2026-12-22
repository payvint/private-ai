import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { buildFoodWrites } from "../../../src/workflows/food/build.ts";
import { type FoodFacts, checkFoodActions } from "../../../src/workflows/food/check.ts";
import type { FoodModelAction } from "../../../src/workflows/food/schema.ts";

/** Facts for a message on Tuesday 15 Dec 2026 at 10:00 UTC: two meals shown, #1 with two items and #2 with one. */
function facts(over: Partial<FoodFacts> = {}): FoodFacts {
	return {
		message: "2 eggs and toast",
		words: "2 eggs and toast",
		meals: {
			1: {
				task: "t-1",
				at: "2026-12-15T08:00:00.000Z",
				items: { 1: { foodId: 2001, grams: 88, words: "egg" }, 2: { foodId: 2003, grams: 28, words: "toast" } },
			},
			2: { task: "t-2", at: "2026-12-14T08:00:00.000Z", items: { 1: { foodId: 2007, grams: 140, words: "pasta" } } },
		},
		sentAt: "2026-12-15T10:00:00.000Z",
		zone: "UTC",
		...over,
	};
}

/** A model action with `sure` true unless the test says otherwise. */
const act = (fields: Partial<FoodModelAction> & Pick<FoodModelAction, "action" | "quote">): FoodModelAction => ({ sure: true, ...fields }) as FoodModelAction;

const one = (action: FoodModelAction, over: Partial<FoodFacts> = {}) => checkFoodActions([action], facts(over))[0];

describe("the amount of a log is written in the quote, in digits, words or a fraction", () => {
	const said = (words: string) => ({ message: words, words });

	it("a number word, an article and a fraction are written amounts", () => {
		expect(one(act({ action: "log", food: "eggs", amount: 2, quote: "two eggs" }), said("two eggs"))).toMatchObject({ do: "log", amount: 2 });
		expect(one(act({ action: "log", food: "banana", amount: 1, quote: "a banana" }), said("a banana"))).toMatchObject({ do: "log", amount: 1 });
		expect(one(act({ action: "log", food: "banana", amount: 0.5, quote: "half a banana" }), said("half a banana"))).toMatchObject({ do: "log", amount: 0.5 });
		expect(one(act({ action: "log", food: "rice", amount: 0.5, unit: "cup", quote: "1/2 cup rice" }), said("1/2 cup rice"))).toMatchObject({
			do: "log",
			amount: 0.5,
			unit: "cup",
		});
	});

	it("an amount the quote has no number for was made up: it is dropped, with a unit that needs it, and the food is kept", () => {
		const banana = one(act({ action: "log", food: "banana", amount: 3, quote: "banana" }), said("banana"));
		expect(banana).toMatchObject({ do: "log", food: "banana" });
		expect(banana).not.toHaveProperty("amount");
		const rice = one(act({ action: "log", food: "rice", amount: 200, unit: "g", quote: "rice" }), said("rice"));
		expect(rice).toMatchObject({ do: "log", food: "rice" });
		expect(rice).not.toHaveProperty("amount");
		expect(rice).not.toHaveProperty("unit");
		const cup = one(act({ action: "log", food: "rice", amount: 2, unit: "cup", quote: "rice" }), said("rice"));
		expect(cup).toMatchObject({ do: "log", unit: "cup" });
		expect(cup).not.toHaveProperty("amount");
	});

	it("an amount with float noise is the number in the words", () => {
		expect(one(act({ action: "log", food: "banana", amount: 0.5000000000000001, quote: "half a banana" }), said("half a banana"))).toMatchObject({ amount: 0.5 });
		expect(one(act({ action: "change", meal: 1, item: 1, amount: 2.0000000000000004, quote: "2 eggs" }), said("2 eggs"))).toMatchObject({ do: "change", amount: 2 });
	});

	it("an amount of 0, negative or not a number is no amount: the food is kept with no amount and no unit", () => {
		const said2 = { message: "2 eggs and toast", words: "2 eggs and toast" };
		for (const amount of [0, -1, Number.NaN]) {
			const toast = one(act({ action: "log", food: "toast", amount, unit: "", quote: "2 eggs and toast" }), said2);
			expect(toast).toMatchObject({ do: "log", food: "toast", unsure: false, badDay: false });
			expect(toast).not.toHaveProperty("amount");
			expect(toast).not.toHaveProperty("unit");
		}
	});

	it("a change with an amount of 0 is none, since a change needs a written amount", () => {
		expect(one(act({ action: "change", meal: 1, item: 1, amount: 0, quote: "2 eggs and toast" }), { message: "2 eggs and toast", words: "2 eggs and toast" })).toEqual({
			do: "none",
			why: "amount_not_yours",
		});
	});

	it("a change may write its amount as a word", () => {
		expect(one(act({ action: "change", meal: 1, item: 1, amount: 3, quote: "three eggs" }), said("no, three eggs"))).toMatchObject({ do: "change", amount: 3 });
	});
});

describe("the checks of a food message", () => {
	it("a none is a none, and a quote that is not in your words is none", () => {
		expect(one(act({ action: "none", quote: "2 eggs" }))).toEqual({ do: "none", why: "model_none" });
		expect(one(act({ action: "log", food: "egg", amount: 3, quote: "3 eggs" }))).toEqual({ do: "none", why: "quote_not_yours" });
	});

	it("a log names its food in the quote, and an amount must be written in the quote", () => {
		expect(one(act({ action: "log", food: "banana", quote: "2 eggs" }))).toEqual({ do: "none", why: "food_not_in_quote" });
		expect(one(act({ action: "log", food: "egg", amount: 3, quote: "2 eggs" }))).toEqual({ do: "none", why: "amount_not_yours" });
	});

	it("a log in grams, kilograms, millilitres or litres needs an amount", () => {
		const rice = { message: "rice", words: "rice" };
		expect(one(act({ action: "log", food: "rice", unit: "g", quote: "rice" }), rice)).toEqual({ do: "none", why: "no_amount" });
		expect(one(act({ action: "log", food: "milk", unit: "l", quote: "milk" }), { message: "milk", words: "milk" })).toEqual({ do: "none", why: "no_amount" });
	});

	it("a log keeps the amount, the unit it knows, the state and the quote; a unit it does not know is dropped", () => {
		expect(one(act({ action: "log", food: "rice", amount: 150, unit: "g", quote: "2 eggs" }))).toEqual({ do: "none", why: "food_not_in_quote" });
		const logged = one(act({ action: "log", food: "egg", amount: 2, unit: "bunch", state: "boiled", quote: "2 eggs" }));
		expect(logged).toEqual({ do: "log", food: "egg", quote: "2 eggs", amount: 2, state: "boiled", words: "egg", unsure: false, badDay: false });
		expect(one(act({ action: "log", food: "egg", amount: 2, unit: "g", quote: "2 eggs" }), { message: "2 eggs 60 g" })).toEqual({
			do: "log",
			food: "egg",
			quote: "2 eggs",
			amount: 2,
			unit: "g",
			words: "egg",
			unsure: false,
			badDay: false,
		});
	});

	it("a log the model is not sure of is unsure", () => {
		expect(one(act({ action: "log", food: "toast", quote: "toast", sure: false }))).toMatchObject({ do: "log", unsure: true });
	});

	it("an add must name a shown meal, and every add names the same meal", () => {
		expect(one(act({ action: "add", meal: 9, food: "banana", quote: "also a banana" }), { message: "also a banana", words: "also a banana" })).toEqual({ do: "none", why: "no_meal" });
		const two = checkFoodActions(
			[act({ action: "add", meal: 1, food: "banana", quote: "banana" }), act({ action: "add", meal: 2, food: "rice", quote: "rice" })],
			facts({ message: "banana and rice", words: "banana and rice" }),
		);
		expect(two).toEqual([
			{ do: "add", meal: 1, food: "banana", quote: "banana", words: "banana", unsure: false },
			{ do: "none", why: "two_meals" },
		]);
	});

	it("a change needs a shown meal, a shown item and an amount written in the quote", () => {
		const over = { message: "the rice was 200 g", words: "the rice was 200 g" };
		expect(one(act({ action: "change", meal: 9, item: 1, amount: 200, unit: "g", quote: "200 g" }), over)).toEqual({ do: "none", why: "no_meal" });
		expect(one(act({ action: "change", meal: 1, item: 9, amount: 200, unit: "g", quote: "200 g" }), over)).toEqual({ do: "none", why: "no_item" });
		expect(one(act({ action: "change", meal: 1, item: 1, amount: 300, unit: "g", quote: "200 g" }), over)).toEqual({ do: "none", why: "amount_not_yours" });
		expect(one(act({ action: "change", meal: 1, item: 1, amount: 200, unit: "g", quote: "200 g" }), over)).toEqual({
			do: "change",
			meal: 1,
			item: 1,
			amount: 200,
			unit: "g",
			words: "200 g",
			unsure: false,
		});
	});

	it("a remove needs a shown meal, and a shown item when it names one", () => {
		expect(one(act({ action: "remove", meal: 9, quote: "2 eggs" }))).toEqual({ do: "none", why: "no_meal" });
		expect(one(act({ action: "remove", meal: 1, item: 9, quote: "toast" }))).toEqual({ do: "none", why: "no_item" });
		expect(one(act({ action: "remove", meal: 1, quote: "2 eggs" }))).toEqual({ do: "remove", meal: 1, unsure: false });
		expect(one(act({ action: "remove", meal: 1, item: 2, quote: "toast", sure: false }))).toEqual({ do: "remove", meal: 1, item: 2, unsure: true });
	});

	it("a day, in your words, gives the log its time; the message's own day gives none", () => {
		const yesterday = { message: "pasta yesterday", words: "pasta yesterday" };
		const pasta = act({ action: "log", food: "pasta", quote: "pasta", day: "yesterday" });
		expect(one(pasta, yesterday)).toMatchObject({ do: "log", at: "2026-12-14T08:00:00.000Z", badDay: false });
		expect(one(act({ action: "log", food: "egg", quote: "eggs", day: "today" }), { message: "eggs today", words: "eggs today" })).toEqual({
			do: "log",
			food: "egg", quote: "eggs",
			words: "egg",
			unsure: false,
			badDay: false,
		});
	});

	it("a day that is not in your words is none; a day code cannot read, or a future or old day, is a bad day", () => {
		expect(one(act({ action: "log", food: "pasta", quote: "pasta", day: "yesterday" }), { message: "pasta", words: "pasta" })).toEqual({
			do: "none",
			why: "day_not_yours",
		});
		for (const day of ["blarg", "14 Dec 2027", "1 Jan 2020"]) {
			expect(one(act({ action: "log", food: "pasta", quote: "pasta", day }), { message: `pasta ${day}`, words: `pasta ${day}` })).toMatchObject({
				do: "log",
				badDay: true,
			});
		}
	});

	it("two logs on different days are two meals: the second is none, and the first is kept", () => {
		const both = checkFoodActions(
			[
				act({ action: "log", food: "egg", amount: 2, quote: "2 eggs" }),
				act({ action: "log", food: "pasta", quote: "pasta", day: "yesterday" }),
			],
			facts({ message: "2 eggs, pasta yesterday", words: "2 eggs, pasta yesterday" }),
		);
		expect(both[0]).toMatchObject({ do: "log", food: "egg" });
		expect(both[1]).toEqual({ do: "none", why: "two_days" });
	});

	it("the configured units and the knowledge of the words are used: a food with no words is none", () => {
		expect(CONFIG.food.units.g).toContain("g");
		expect(one(act({ action: "log", food: "", quote: "2 eggs" }))).toEqual({ do: "none", why: "no_food" });
	});
});

describe("the day of a food log with punctuation after the day words (ticket 17, eval part 3)", () => {
	it("yesterday, is yesterday: the log is stored at yesterday's time", () => {
		const yesterday = { message: "pasta yesterday", words: "pasta yesterday" };
		expect(one(act({ action: "log", food: "pasta", quote: "pasta", day: "yesterday," }), yesterday)).toMatchObject({
			do: "log",
			at: "2026-12-14T08:00:00.000Z",
			badDay: false,
		});
	});
});

describe("an item is labelled by its food, not by the whole quote (eval 2, part 1)", () => {
	const rice = { message: "rice 150 g", words: "rice 150 g" };

	it("a log with an amount is labelled by its food: rice 150 g is rice", () => {
		expect(one(act({ action: "log", quote: "rice 150 g", food: "rice", amount: 150, unit: "g" }), rice)).toMatchObject({ do: "log", food: "rice", words: "rice" });
	});

	it("a quote with two foods labels each item by its own food", () => {
		const said = "Lunch was chicken and rice.";
		const checked = checkFoodActions(
			[act({ action: "log", quote: said, food: "chicken" }), act({ action: "log", quote: said, food: "rice" })],
			facts({ message: said, words: said }),
		);
		expect(checked).toMatchObject([
			{ do: "log", words: "chicken" },
			{ do: "log", words: "rice" },
		]);
	});

	it("an add is labelled by its food too", () => {
		expect(one(act({ action: "add", meal: 1, food: "rice", amount: 150, unit: "g", quote: "rice 150 g" }), rice)).toMatchObject({ do: "add", words: "rice" });
	});
});

describe("a food not found is named by its food (eval 2, part 1)", () => {
	it("the not-found list holds the food, not the quote", () => {
		const said = "rice 150 g and pasta";
		const checked = checkFoodActions([act({ action: "log", quote: "rice 150 g", food: "rice", amount: 150, unit: "g" })], facts({ message: said, words: said }));
		const built = buildFoodWrites({
			checked,
			matches: [{ notFound: true }],
			shown: {},
			sentAt: "2026-12-15T10:00:00.000Z",
			defaultOf: () => undefined,
			foodOf: () => undefined,
		});
		expect(built.notFound).toEqual(["rice"]);
	});
});
