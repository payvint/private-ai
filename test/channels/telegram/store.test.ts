import { describe, expect, it } from "vitest";
import {
	linkOf,
	markHandled,
	nextOffset,
	pendingRows,
	questionRow,
	recordFailure,
	rememberMessage,
	saveBatch,
} from "../../../src/channels/telegram/store.ts";
import { MIGRATIONS } from "../../../src/store/migrations.ts";
import { questionLog } from "../../../src/store/questions.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { count } from "../../helpers.ts";
import { testDatabase } from "./fakes.ts";

const AT = "2026-12-14T10:00:00.000Z";

describe("the Telegram tables", () => {
	it("migration 2 adds the handled marker, attempts, question choices and the bot's message map", () => {
		const { db, remove } = testDatabase();
		const columns = (table: string) =>
			db
				.prepare(`PRAGMA table_info(${table})`)
				.all()
				.map((row) => String(row.name));
		expect(columns("telegram_updates")).toEqual(expect.arrayContaining(["handled_at", "attempts"]));
		expect(columns("questions")).toContain("choices");
		expect(columns("telegram_messages")).toEqual(["chat_id", "message_id", "question_id", "role"]);
		expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: MIGRATIONS.length });
		remove();
	});

	it("the offset is unset before the first batch, then saved with the batch", () => {
		const { db, remove } = testDatabase();
		expect(nextOffset(db)).toBeUndefined();
		saveBatch(db, [], 7, AT);
		expect(nextOffset(db)).toBe(7);
		saveBatch(db, [], 9, AT);
		expect(nextOffset(db)).toBe(9);
		remove();
	});

	it("a repeated update ID is saved once, and the first copy is kept", () => {
		const { db, remove } = testDatabase();
		saveBatch(db, [{ updateId: 1, body: "first", handled: false }], 2, AT);
		saveBatch(db, [{ updateId: 1, body: "second", handled: false }], 2, AT);
		expect(count(db, "telegram_updates")).toBe(1);
		expect(pendingRows(db)).toEqual([{ updateId: 1, body: "first" }]);
		remove();
	});

	it("lists the pending updates in update-ID order, and leaves out the handled ones", () => {
		const { db, remove } = testDatabase();
		saveBatch(
			db,
			[
				{ updateId: 3, body: "c", handled: false },
				{ updateId: 1, body: "a", handled: false },
				{ updateId: 2, body: "", handled: true },
			],
			4,
			AT,
		);
		expect(pendingRows(db).map((row) => row.updateId)).toEqual([1, 3]);
		markHandled(db, 1, AT);
		expect(pendingRows(db).map((row) => row.updateId)).toEqual([3]);
		remove();
	});

	it("a failed update is retried, and given up at the cap so it stops blocking", () => {
		const { db, remove } = testDatabase();
		saveBatch(db, [{ updateId: 5, body: "x", handled: false }], 6, AT);
		expect(recordFailure(db, 5, 2, AT)).toBe("retry");
		expect(pendingRows(db)).toHaveLength(1);
		expect(recordFailure(db, 5, 2, AT)).toBe("gave_up");
		expect(pendingRows(db)).toHaveLength(0);
		remove();
	});

	it("links a message of ours to its question, and reports an unknown message as none", () => {
		const { db, remove } = testDatabase();
		createTask(db, { id: "1", plan: {}, at: AT });
		const question = questionLog(db).asked(1, "ask", "Which?", AT, ["Yes", "No"]);
		rememberMessage(db, 1, 60, question, "question");
		rememberMessage(db, 1, 61, question, "comment");
		expect(linkOf(db, 1, 60)).toEqual({ questionId: question, role: "question" });
		expect(linkOf(db, 1, 61)).toEqual({ questionId: question, role: "comment" });
		expect(linkOf(db, 1, 999)).toBeUndefined();
		remove();
	});

	it("reads a question with its choices and whether it is answered", () => {
		const { db, remove } = testDatabase();
		createTask(db, { id: "1", plan: {}, at: AT });
		const log = questionLog(db);
		const question = log.asked(1, "ask", "Which?", AT, ["Yes", "No"]);
		expect(questionRow(db, question)).toEqual({ task: 1, question: "Which?", choices: ["Yes", "No"], answered: false });
		log.answered(1, question, "Yes", AT);
		expect(questionRow(db, question)?.answered).toBe(true);
		expect(questionRow(db, 999)).toBeUndefined();
		remove();
	});

	it("a question asked without choices has an empty list", () => {
		const { db, remove } = testDatabase();
		createTask(db, { id: "1", plan: {}, at: AT });
		const question = questionLog(db).asked(1, "ask", "Free text?", AT);
		expect(questionRow(db, question)?.choices).toEqual([]);
		remove();
	});
});
