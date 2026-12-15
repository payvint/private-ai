import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTask } from "../../src/store/tasks.ts";
import { lastReading, recordDecision } from "../../src/store/decisions.ts";
import { originOf, recentTaskOfKind, recordMessage, tasksOfMessage } from "../../src/store/origins.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

const AT = "2026-12-15T08:00:00.000Z";

describe("which task each message belongs to", () => {
	let scratch: ReturnType<typeof testDatabase>;

	beforeEach(() => {
		scratch = testDatabase();
		for (const id of ["1", "2", "3"]) createTask(scratch.db, { id, plan: {}, at: AT });
	});
	afterEach(() => scratch.remove());

	it("a message's tasks are its origins and the replies sent for it, but not the message a reading read", () => {
		recordMessage(scratch.db, { chatId: 1, messageId: 10, task: "1", role: "origin", kind: "part@1", at: AT });
		recordMessage(scratch.db, { chatId: 1, messageId: 10, task: "2", role: "ask", kind: "reading@1", at: AT });
		recordMessage(scratch.db, { chatId: 1, messageId: 10, task: "1", role: "origin", kind: "part@1", at: AT });
		recordMessage(scratch.db, { chatId: 1, messageId: 11, task: "3", role: "reply", at: AT });
		expect(tasksOfMessage(scratch.db, 1, 10)).toEqual(["1"]);
		expect(tasksOfMessage(scratch.db, 1, 11)).toEqual(["3"]);
		expect(tasksOfMessage(scratch.db, 1, 99)).toEqual([]);
	});

	it("a task's origin is the message it answers: the origin, or the message a reading read", () => {
		recordMessage(scratch.db, { chatId: 1, messageId: 10, task: "1", role: "origin", kind: "part@1", at: AT });
		recordMessage(scratch.db, { chatId: 1, messageId: 12, task: "2", role: "ask", kind: "reading@1", at: AT });
		expect(originOf(scratch.db, "1")).toEqual({ chatId: 1, messageId: 10 });
		expect(originOf(scratch.db, "2")).toEqual({ chatId: 1, messageId: 12 });
		expect(originOf(scratch.db, "3")).toBeUndefined();
	});

	it("the newest task of a kind that started since a time is the recent log, and nothing else is", () => {
		recordMessage(scratch.db, { chatId: 1, messageId: 10, task: "1", role: "origin", kind: "weight@1", at: "2026-12-15T07:00:00.000Z" });
		recordMessage(scratch.db, { chatId: 1, messageId: 11, task: "2", role: "origin", kind: "weight@1", at: AT });
		recordMessage(scratch.db, { chatId: 1, messageId: 12, task: "3", role: "origin", kind: "part@1", at: AT });
		expect(recentTaskOfKind(scratch.db, "2026-12-15T07:30:00.000Z", ["weight@1"])).toBe("2");
		expect(recentTaskOfKind(scratch.db, "2026-12-15T08:30:00.000Z", ["weight@1"])).toBeUndefined();
		expect(recentTaskOfKind(scratch.db, "2026-12-15T07:30:00.000Z", [])).toBeUndefined();
	});

	it("a task's newest reading decision is the one the answer reads", () => {
		recordDecision(scratch.db, { kind: "reading", task: "1", detail: { status: "ask", labels: ["a"] }, at: AT });
		recordDecision(scratch.db, { kind: "reading", task: "1", detail: { status: "chosen", label: "a" }, at: AT });
		expect(lastReading(scratch.db, "1")).toEqual({ status: "chosen", label: "a" });
		expect(lastReading(scratch.db, "2")).toBeUndefined();
	});
});
