import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { feedbackEntries, lastRepliedTask, recordFeedback } from "../../src/store/feedback.ts";
import { recordMessage } from "../../src/store/origins.ts";
import { createTask } from "../../src/store/tasks.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

const AT = "2026-12-15T08:00:00.000Z";
const LATER = "2026-12-15T09:00:00.000Z";

describe("the feedback store", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: DatabaseSync;

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
		for (const id of ["1", "2", "3"]) createTask(db, { id, plan: {}, at: AT });
	});
	afterEach(() => scratch.remove());

	const entry = (overrides: Partial<Parameters<typeof recordFeedback>[1]> = {}) => ({
		chatId: 1,
		messageId: 50,
		taskId: "1",
		replyTo: undefined,
		text: "the label is wrong",
		at: AT,
		...overrides,
	});

	it("stores a feedback message once: a repeat of the same message is not stored again", () => {
		expect(recordFeedback(db, entry())).toBe(true);
		expect(recordFeedback(db, entry({ text: "sent twice" }))).toBe(false);
		expect(feedbackEntries(db, "")).toEqual([
			{ id: 1, chatId: 1, messageId: 50, taskId: "1", replyTo: undefined, text: "the label is wrong", at: AT },
		]);
	});

	it("stores feedback with no task, and keeps the message it replies to", () => {
		recordFeedback(db, entry({ taskId: undefined, replyTo: 49 }));
		expect(feedbackEntries(db, "")).toEqual([
			{ id: 1, chatId: 1, messageId: 50, taskId: undefined, replyTo: 49, text: "the label is wrong", at: AT },
		]);
	});

	it("the last replied task is the newest task with a reply in the chat", () => {
		recordMessage(db, { chatId: 1, messageId: 60, task: "1", role: "reply", at: AT });
		recordMessage(db, { chatId: 1, messageId: 61, task: "2", role: "reply", at: LATER });
		expect(lastRepliedTask(db, 1)).toBe("2");
		expect(lastRepliedTask(db, 1, "2")).toBe("1");
	});

	it("on a tie in time, the reply stored last is the newest", () => {
		recordMessage(db, { chatId: 1, messageId: 60, task: "1", role: "reply", at: AT });
		recordMessage(db, { chatId: 1, messageId: 61, task: "2", role: "reply", at: AT });
		expect(lastRepliedTask(db, 1)).toBe("2");
	});

	it("origins and asks are not replies, and other chats are not this chat", () => {
		recordMessage(db, { chatId: 1, messageId: 60, task: "1", role: "origin", at: LATER });
		recordMessage(db, { chatId: 1, messageId: 61, task: "2", role: "ask", at: LATER });
		recordMessage(db, { chatId: 2, messageId: 62, task: "3", role: "reply", at: LATER });
		expect(lastRepliedTask(db, 1)).toBeUndefined();
		expect(lastRepliedTask(db, 2)).toBe("3");
	});

	it("excluding the only replied task leaves none", () => {
		recordMessage(db, { chatId: 1, messageId: 60, task: "1", role: "reply", at: AT });
		expect(lastRepliedTask(db, 1, "1")).toBeUndefined();
	});

	it("the entries since a time are the ones at or after it, oldest first", () => {
		recordFeedback(db, entry({ messageId: 50, at: "2026-12-14T08:00:00.000Z", text: "old" }));
		recordFeedback(db, entry({ messageId: 51, at: AT, text: "at the time" }));
		recordFeedback(db, entry({ messageId: 52, at: LATER, text: "newer" }));
		expect(feedbackEntries(db, AT).map((item) => item.text)).toEqual(["at the time", "newer"]);
		expect(feedbackEntries(db, LATER).map((item) => item.text)).toEqual(["newer"]);
		expect(feedbackEntries(db, "").map((item) => item.text)).toEqual(["old", "at the time", "newer"]);
	});
});
