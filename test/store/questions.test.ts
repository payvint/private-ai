import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTask } from "../../src/store/tasks.ts";
import { openDatabase } from "../../src/store/database.ts";
import { openQuestions, questionLog } from "../../src/store/questions.ts";
import { scratchFolder } from "../helpers.ts";

describe("the store's questions", () => {
	let scratch: { path: string; remove: () => void };
	beforeEach(() => {
		scratch = scratchFolder("pai-questions-");
	});
	afterEach(() => scratch.remove());

	it("records a question once per open task and step, and an answer once", () => {
		const db = openDatabase(join(scratch.path, "t.db"));
		createTask(db, { id: "7", plan: {}, at: "2026-12-14T10:00:00.000Z" });
		const log = questionLog(db);
		const first = log.asked(7, "ask", "Which?", "2026-12-14T10:00:00.000Z");
		expect(log.asked(7, "ask", "Which?", "2026-12-14T10:00:01.000Z")).toBe(first);
		expect(openQuestions(db, 7)).toBe(1);
		expect(log.answered(7, first, "yes", "2026-12-14T10:01:00.000Z")).toBe(true);
		expect(log.answered(7, first, "no", "2026-12-14T10:02:00.000Z")).toBe(false);
		expect(openQuestions(db, 7)).toBe(0);
		db.close();
	});

	it("does not answer a question that belongs to another task", () => {
		const db = openDatabase(join(scratch.path, "t.db"));
		createTask(db, { id: "1", plan: {}, at: "2026-12-14T10:00:00.000Z" });
		createTask(db, { id: "2", plan: {}, at: "2026-12-14T10:00:00.000Z" });
		const log = questionLog(db);
		const question = log.asked(1, "ask", "Which?", "2026-12-14T10:00:00.000Z");
		expect(log.answered(2, question, "yes", "2026-12-14T10:01:00.000Z")).toBe(false);
		expect(openQuestions(db, 1)).toBe(1);
		db.close();
	});

	it("asks a new question after the earlier one for the same step is answered", () => {
		const db = openDatabase(join(scratch.path, "t.db"));
		createTask(db, { id: "3", plan: {}, at: "2026-12-14T10:00:00.000Z" });
		const log = questionLog(db);
		const first = log.asked(3, "ask", "Which?", "2026-12-14T10:00:00.000Z");
		log.answered(3, first, "a", "2026-12-14T10:01:00.000Z");
		const second = log.asked(3, "ask", "Which again?", "2026-12-14T10:02:00.000Z");
		expect(second).not.toBe(first);
		db.close();
	});
});

describe("a question's choices", () => {
	it("are kept with the question as JSON, and nothing is kept when there are none", () => {
		const scratch = scratchFolder("pai-choices-");
		const db = openDatabase(join(scratch.path, "t.db"));
		createTask(db, { id: "9", plan: {}, at: "2026-12-14T10:00:00.000Z" });
		const log = questionLog(db);
		const withChoices = log.asked(9, "ask", "Which?", "2026-12-14T10:00:00.000Z", ["Yes", "No"]);
		const without = log.asked(9, "other", "Free text?", "2026-12-14T10:00:00.000Z");
		expect(db.prepare("SELECT choices FROM questions WHERE id = ?").get(withChoices)).toEqual({ choices: '["Yes","No"]' });
		expect(db.prepare("SELECT choices FROM questions WHERE id = ?").get(without)).toEqual({ choices: null });
		db.close();
		scratch.remove();
	});
});
