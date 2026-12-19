import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { type Harness, actions, harness, waitFor } from "./harness.ts";
import { foodList, mealRows } from "./food-harness.ts";

let list: ReturnType<typeof foodList> | undefined;
let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	list?.remove();
	h = undefined;
	list = undefined;
});

/** Sends /food with the words, and waits for the next reply (or question) to arrive. */
async function food(words: string, messageId: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, `/food ${words}`, { command: "food" }));
	await waitFor(() => (h?.sent.length ?? 0) > before || Number(h?.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n) > 0);
}

/** Sends the food reader's question to the chat with its buttons, as the sweep does. */
async function sendQuestion(): Promise<void> {
	await waitFor(() => h?.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n === 1);
	await h?.sweep();
}

/** Answers the open question, as the chat does: a button's words, or what you typed. */
async function answerWith(text: string): Promise<void> {
	const question = h?.db.prepare("SELECT id, task_id FROM questions WHERE answered_at IS NULL ORDER BY id DESC LIMIT 1").get();
	await h?.runtime().answer(Number(question?.task_id), Number(question?.id), text);
}

const last = (): string => h?.sent.at(-1)?.text ?? "";
const EGG = { action: "log", food: "egg", amount: 2, quote: "2 eggs" };

describe("a food message the reader cannot check is not stored", () => {
	it("a quote that is not in your words, an amount not written, or a meal not shown: nothing is stored", async () => {
		list = foodList();
		h = await harness(
			[actions({ action: "log", food: "egg", amount: 3, quote: "3 eggs" }), actions({ action: "log", food: "egg", amount: 3, quote: "2 eggs" }), actions({ action: "add", meal: 9, food: "rice", quote: "2 eggs" })],
			"UTC",
			{ nutrition: list.db },
		);
		await food("2 eggs", 10);
		expect(last()).toBe(CONFIG.food.notLoggedText);
		await food("2 eggs", 11);
		expect(last()).toBe(CONFIG.food.notLoggedText);
		await food("2 eggs", 12);
		expect(last()).toBe(CONFIG.food.notLoggedText);
		expect(mealRows(h.db)).toEqual([]);
	});

	it("a log the model is not sure of asks Log ... ? with Yes and No, and Yes stores it", async () => {
		list = foodList();
		h = await harness([actions({ ...EGG, sure: false }), { choices: [{ item: 1, choice: 1 }] }], "UTC", { nutrition: list.db });
		await food("2 eggs", 10);
		await sendQuestion();
		expect(h.sent[0]).toMatchObject({ text: "Log 2 eggs (88 g)?" });
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.yesLabel);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.noLabel);
		expect(mealRows(h.db)).toEqual([]);
		await answerWith(CONFIG.weight.yesLabel);
		await waitFor(() => h?.sent.length === 2);
		expect(h.sent[1]?.text).toContain("This meal: about 130 kcal");
		expect(mealRows(h.db)).toEqual([expect.objectContaining({ items: 1 })]);
	});

	it("no answer in time replies that no answer came, and stores nothing", async () => {
		list = foodList();
		h = await harness([actions({ ...EGG, sure: false }), { choices: [{ item: 1, choice: 1 }] }], "UTC", { nutrition: list.db });
		await food("2 eggs", 10);
		await sendQuestion();
		await h.advance((CONFIG.intake.answerMinutes + 1) * 60_000);
		await waitFor(() => h?.sent.length === 2);
		expect(last()).toBe(CONFIG.intake.expiredText);
		expect(mealRows(h.db)).toEqual([]);
	});

	it("No on that question stores nothing", async () => {
		list = foodList();
		h = await harness([actions({ ...EGG, sure: false }), { choices: [{ item: 1, choice: 1 }] }], "UTC", { nutrition: list.db });
		await food("2 eggs", 10);
		await sendQuestion();
		await answerWith(CONFIG.weight.noLabel);
		await waitFor(() => h?.sent.length === 2);
		expect(last()).toBe(CONFIG.food.notLoggedText);
		expect(mealRows(h.db)).toEqual([]);
	});

	it("a typed comment starts a comment task that reads again, and never asks again: still unsure, nothing stored", async () => {
		list = foodList();
		h = await harness([actions({ ...EGG, sure: false }), { choices: [{ item: 1, choice: 1 }] }, actions({ ...EGG, sure: false }), { choices: [{ item: 1, choice: 1 }] }], "UTC", { nutrition: list.db });
		await food("2 eggs", 10);
		await sendQuestion();
		await answerWith("make it 3 eggs");
		await waitFor(() => h?.sent.length === 2);
		expect(last()).toBe(CONFIG.food.stillUnsureText);
		expect(h.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n).toBe(0);
		expect(mealRows(h.db)).toEqual([]);
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%food@1%'").get()?.n).toBe(2);
	});
});

describe("a food not in the food list", () => {
	it("one of two not found is asked about with the rest, and Yes stores the found one", async () => {
		list = foodList();
		h = await harness(
			[actions({ action: "log", food: "pizza", quote: "pizza" }, { action: "log", food: "rice", quote: "rice" }), actions({ action: "log", food: "pizza", quote: "pizza" }, { action: "log", food: "egg", amount: 2, quote: "2 eggs" })],
			"UTC",
			{ nutrition: list.db },
		);
		await food("pizza and rice", 10);
		await sendQuestion();
		expect(h.sent[0]).toMatchObject({ text: "I couldn't find pizza in the food list. Log the rest?" });
		await answerWith(CONFIG.weight.yesLabel);
		await waitFor(() => h?.sent.length === 2);
		expect(h.sent[1]?.text).toContain("- rice: 158 g");
		expect(mealRows(h.db)).toEqual([expect.objectContaining({ items: 1 })]);
	});

	it("every food not found: the reply says so and nothing is stored", async () => {
		list = foodList();
		h = await harness([actions({ action: "log", food: "pizza", quote: "pizza" })], "UTC", { nutrition: list.db });
		await food("pizza", 10);
		expect(last()).toBe("I couldn't find pizza in the food list, so nothing was logged.");
		expect(mealRows(h.db)).toEqual([]);
	});

	it("a model that chooses none of the candidates leaves the food not found", async () => {
		list = foodList();
		h = await harness([actions({ ...EGG }), { choices: [{ item: 1, choice: 0 }] }], "UTC", { nutrition: list.db });
		await food("2 eggs", 10);
		expect(last()).toBe("I couldn't find 2 eggs in the food list, so nothing was logged.");
		expect(mealRows(h.db)).toEqual([]);
	});
});

describe("a past day and the food list", () => {
	it("yesterday I had pasta is stored yesterday at 08:00, and today's total leaves it out", async () => {
		list = foodList();
		h = await harness(
			[actions({ action: "log", food: "pasta", quote: "pasta", day: "yesterday" }), actions({ action: "log", food: "rice", quote: "rice" })],
			"UTC",
			{ nutrition: list.db },
		);
		await food("yesterday I had pasta", 10);
		expect(last().split("\n")[0]).toBe("This meal: about 220 kcal (180–270), 8 g protein.");
		expect(last()).toContain("Yesterday: 220 kcal, 8 g protein.");
		expect(mealRows(h.db)).toEqual([expect.objectContaining({ at: "2026-12-14T08:00:00.000Z" })]);
		await food("rice", 11);
		expect(last()).toContain("Today: 210 kcal, 4 g protein.");
	});

	it("a meal logged for yesterday after today's meal: yesterday's total leaves today's meal out", async () => {
		list = foodList();
		h = await harness(
			[actions({ action: "log", food: "rice", quote: "rice" }), actions({ action: "log", food: "pasta", quote: "pasta", day: "yesterday" })],
			"UTC",
			{ nutrition: list.db },
		);
		await food("rice", 10);
		expect(last()).toContain("Today: 210 kcal, 4 g protein.");
		await food("yesterday I had pasta", 11);
		expect(last()).toContain("Yesterday: 220 kcal, 8 g protein.");
	});

	it("a day that is too old asks for the day, and Yes logs the meal for today", async () => {
		list = foodList();
		h = await harness([actions({ action: "log", food: "pasta", quote: "pasta", day: "1 Jan 2020" })], "UTC", { nutrition: list.db });
		await food("pasta on 1 Jan 2020", 10);
		await sendQuestion();
		expect(h.sent[0]).toMatchObject({ text: 'I couldn\'t tell which day "1 Jan 2020" is. Should I log this meal for today?' });
		await answerWith(CONFIG.weight.yesLabel);
		await waitFor(() => h?.sent.length === 2);
		expect(mealRows(h.db)).toEqual([expect.objectContaining({ at: "2026-12-15T08:00:00.000Z" })]);
	});
});

describe("without a food list", () => {
	it("the reply says the food list is not installed, and nothing is stored", async () => {
		h = await harness([actions({ ...EGG })], "UTC");
		await food("2 eggs", 10);
		expect(last()).toBe(CONFIG.food.noDatabaseText);
		expect(mealRows(h.db)).toEqual([]);
	});
});
