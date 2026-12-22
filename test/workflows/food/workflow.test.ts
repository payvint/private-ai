import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { actions, harness, type Harness } from "../harness.ts";
import { searchFoods } from "../../../src/workflows/food/nutrition/search.ts";
import { foodList, mealRows } from "./harness.ts";
import { waitFor } from "../../channels/telegram/fakes.ts";

/** The food list of the fixture, with its close. */
let list: ReturnType<typeof foodList> | undefined;
let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	list?.remove();
	h = undefined;
	list = undefined;
});

/** The reader's answer to /food: its actions, then a match (when a food has several candidates). */
const choose = (...choices: Array<{ item: number; choice: number }>) => ({ choices });

/** Sends /food with the words, and waits for the reply. */
async function food(words: string, messageId: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, `/food ${words}`, { command: "food" }));
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** The text of the last reply. */
const last = (): string => h?.sent.at(-1)?.text ?? "";

describe("/food logs a meal from the food list", () => {
	it("2 eggs and toast: one meal with two items, the egg from the medium portion, and the reply with the meal and both items", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "egg", amount: 2, quote: "2 eggs" }, { action: "log", food: "toast", quote: "toast" }),
				choose({ item: 1, choice: 1 }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("2 eggs and toast", 10);
		expect(last().split("\n")).toEqual([
			"This meal: about 200 kcal (160–240), 14 g protein.",
			"- egg: 88 g (Egg, whole, raw)",
			"- toast: 28 g (Bread, toasted, white)",
			"Today: 200 kcal, 14 g protein.",
		]);
		expect(h.sent.at(-1)?.replyTo).toBe(10);
		expect(h.reactions.at(-1)?.emoji).toBe(CONFIG.telegram.reactions.success);
		expect(mealRows(h.db)).toEqual([expect.objectContaining({ items: 2, by: null })]);
	});

	it("a toast the model gave amount 0 with no unit is kept with its usual portion: one meal with the egg and the toast", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "egg", amount: 2, unit: "piece", state: "", quote: "2 eggs and toast" }, { action: "log", food: "toast", amount: 0, unit: "", state: "", quote: "2 eggs and toast" }),
				choose({ item: 1, choice: 1 }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("2 eggs and toast", 10);
		expect(last()).toContain("(Egg, whole, raw)");
		expect(last()).toContain("(Bread, toasted, white)");
		expect(mealRows(h.db)).toEqual([expect.objectContaining({ items: 2, by: null })]);
	});

	it("the match call gets the items and their candidates in its message, after the input", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "egg", amount: 2, unit: "piece", state: "", quote: "2 eggs and toast" }, { action: "log", food: "toast", amount: 0, unit: "", state: "", quote: "2 eggs and toast" }),
				choose({ item: 1, choice: 1 }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("2 eggs and toast", 10);
		const match = h.calls.find((call) => JSON.stringify(call.schema).includes('"choices"'));
		const message = (match?.items ?? []).filter((item) => item.text.startsWith("Input:")).map((item) => item.text).join("\n");
		expect(message).toContain("egg");
		// Two items can share one quote, so an item's line names its food outside the quoted words too.
		const itemLine = message.split("\n").find((line) => line.startsWith("Item 1")) ?? "";
		expect(itemLine.replace(/"[^"]*"/gu, "")).toContain("egg");
		const candidates = searchFoods(list.db, "egg").map((food) => food.name);
		expect(candidates.length).toBeGreaterThan(1);
		for (const name of candidates) expect(message).toContain(name);
	});

	it("the match call sees the item's quote, and the stored item is labelled by its food", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "eggs", amount: 2, unit: "piece", quote: "2 eggs for breakfast" }),
				choose({ item: 1, choice: 1 }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("2 eggs for breakfast", 10);
		const match = h.calls.find((call) => JSON.stringify(call.schema).includes('"choices"'));
		const message = (match?.items ?? []).filter((item) => item.text.startsWith("Input:")).map((item) => item.text).join("\n");
		expect(message).toContain('from "2 eggs for breakfast"');
		const words = h.db.prepare("SELECT words FROM meal_items").all().map((row) => row.words);
		expect(words).toEqual(["eggs"]);
	});

	it("written grams are exact, and the range of a written amount is 5 %", async () => {
		list = foodList();
		h = await harness(
			[
				actions(
					{ action: "log", food: "rice", amount: 150, unit: "g", quote: "rice 150 g" },
					{ action: "log", food: "chicken", amount: 120, unit: "g", quote: "chicken 120 g" },
				),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("rice 150 g, chicken 120 g", 10);
		expect(last()).toContain("- rice: 150 g (Rice, white, cooked)");
		expect(last()).toContain("- chicken: 120 g (Chicken breast, roasted)");
		const items = h.db.prepare("SELECT grams, low_grams, high_grams FROM meal_items ORDER BY n").all();
		expect(items.map((row) => [Number(row.grams), Number(row.low_grams), Number(row.high_grams)])).toEqual([
			[150, 142.5, 157.5],
			[120, 114, 126],
		]);
	});

	it("also a banana, as an add to the meal of the reply, stores the meal again with three items, and supersedes the old one", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "egg", amount: 2, quote: "2 eggs" }, { action: "log", food: "toast", quote: "toast" }),
				choose({ item: 1, choice: 1 }),
				actions({ action: "add", meal: 1, food: "banana", quote: "banana" }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("2 eggs and toast", 10);
		await food("also a banana", 11);
		const rows = mealRows(h.db);
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({ items: 2, by: rows[1]?.task });
		expect(rows[1]).toMatchObject({ items: 3, by: null });
		expect(last().split("\n")[0]).toBe("Updated the meal you ate today.");
		expect(last()).toContain("- banana: 100 g (Bananas, raw)");
	});

	it("the rice was 200 g changes the rice's grams, scales its values, and sets your default, which the next /food rice uses", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "rice", quote: "rice" }),
				actions({ action: "change", meal: 1, item: 1, amount: 200, unit: "g", quote: "200 g" }),
				actions({ action: "log", food: "rice", quote: "rice" }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("rice", 10);
		expect(last()).toContain("- rice: 158 g (Rice, white, cooked)");
		await food("the rice was 200 g", 11);
		expect(last().split("\n")[0]).toBe("Updated the meal you ate today.");
		const kcal = h.db.prepare("SELECT grams, kcal FROM meal_items ORDER BY meal_id DESC, n DESC LIMIT 1").get();
		expect(Number(kcal?.grams)).toBe(200);
		expect(Number(kcal?.kcal)).toBeCloseTo(130 * 2);
		await food("rice", 12);
		expect(last()).toContain("- rice: 200 g (Rice, white, cooked)");
	});

	it("remove an item, and remove a meal: each writes the meal again, or removes it, and says so", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "egg", amount: 2, quote: "2 eggs" }, { action: "log", food: "toast", quote: "toast" }),
				choose({ item: 1, choice: 1 }),
				actions({ action: "remove", meal: 1, item: 2, quote: "toast" }),
				actions({ action: "remove", meal: 1, quote: "2 eggs" }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("2 eggs and toast", 10);
		await food("the toast was not mine", 11);
		expect(last().split("\n")[0]).toBe("Removed toast from the meal you ate today.");
		await food("remove the 2 eggs", 12);
		expect(last().split("\n")).toEqual(["Removed the meal you ate today.", "Today: 0 kcal, 0 g protein."]);
		expect(mealRows(h.db).every((row) => row.by !== null || row.items === 0)).toBe(true);
	});
});

describe("a reply to a food message goes to food (ticket 16, round 2b)", () => {
	/** Replies to the message with the words, as a reply to a message of the bot's (its id is the reply's `replyTo`). */
	async function replyTo(words: string, messageId: number, replyId: number): Promise<void> {
		const before = h?.sent.length ?? 0;
		await h?.workflows.take(h.message(messageId, words, { replyTo: replyId }));
		await waitFor(() => (h?.sent.length ?? 0) > before);
	}

	it("the rice was 200 g, as a reply to the meal's reply, changes that meal", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "rice", quote: "rice" }),
				actions({ action: "change", meal: 1, item: 1, amount: 200, unit: "g", quote: "200 g" }),
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("rice", 10);
		await replyTo("the rice was 200 g", 11, 10);
		expect(last().split("\n")[0]).toBe("Updated the meal you ate today.");
		expect(mealRows(h.db)).toHaveLength(2);
		expect(mealRows(h.db)[0]?.by).not.toBeNull();
	});

	it("a reply that is not about food is read again by the router, as a new message", async () => {
		list = foodList();
		h = await harness(
			[
				actions({ action: "log", food: "rice", quote: "rice" }),
				actions({ action: "none", quote: "thanks" }),
				{ sure: true, parts: [{ kind: "question or request", text: "thanks" }], alternatives: [] },
			],
			"UTC",
			{ nutrition: list.db },
		);
		await food("rice", 10);
		await replyTo("thanks", 11, 10);
		await waitFor(() => h?.decisions("reading").length === 1);
		expect(h.decisions("reading")[0]?.detail).toMatchObject({ status: "split" });
		expect(last()).not.toContain("I didn't find any food to log.");
		expect(mealRows(h.db)).toHaveLength(1);
	});
});
