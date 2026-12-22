import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gatherEntries, reportLines, runFeedback, type ReportEntry } from "../../src/feedback/report.ts";
import { recordFeedback } from "../../src/store/feedback.ts";
import { recordHistory } from "../../src/store/history.ts";
import { recordMessage } from "../../src/store/origins.ts";
import { createTask } from "../../src/store/tasks.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

const AT = "2026-12-15T08:00:00.000Z";
const NOW = new Date("2026-12-20T12:00:00.000Z");

const withTask: ReportEntry = {
	id: 3,
	at: AT,
	text: "the label is wrong",
	taskId: "7",
	kind: "food@1",
	origins: ["2 eggs and toast"],
	replies: ["This meal: about 400 kcal"],
	calls: [
		{ step: "read", response: "two eggs, one slice of toast" },
		{ step: "plan", response: null },
	],
};

const noTask: ReportEntry = { id: 4, at: "2026-12-15T09:30:00.000Z", text: "great, thanks", origins: [], replies: [], calls: [] };

describe("the feedback report: its plain lines", () => {
	it("an entry with a task shows its time, task and kind, your words, your message, the reply and each call", () => {
		expect(reportLines([withTask], { zone: "UTC", days: 7 })).toEqual([
			"#3 15/12/2026, 08:00 · task 7 (food@1)",
			"  you: the label is wrong",
			"  your message: 2 eggs and toast",
			"  reply: This meal: about 400 kcal",
			"  read: two eggs, one slice of toast",
			"  plan: (no response)",
		]);
	});

	it("an entry with no task says so, and a task with no kind says no kind", () => {
		const lines = reportLines([noTask, { ...withTask, kind: undefined }], { zone: "UTC", days: 7 });
		expect(lines[0]).toBe("#4 15/12/2026, 09:30 · no task");
		expect(lines[1]).toBe("  you: great, thanks");
		expect(lines[lines.length - 6]).toBe("#3 15/12/2026, 08:00 · task 7 (no kind)");
	});

	it("a response longer than 300 characters is cut to 300 and an ellipsis", () => {
		const long = `${"a".repeat(299)}bcd`;
		const [, , , , call] = reportLines([{ ...withTask, calls: [{ step: "read", response: long }] }], { zone: "UTC", days: 7 });
		expect(call).toBe(`  read: ${"a".repeat(299)}b…`);
	});

	it("a response of exactly 300 characters is kept whole", () => {
		const exact = "x".repeat(300);
		expect(reportLines([{ ...withTask, calls: [{ step: "read", response: exact }] }], { zone: "UTC" }).at(-1)).toBe(`  read: ${exact}`);
	});

	it("with no feedback it says how many days it looked back, or that there is none yet", () => {
		expect(reportLines([], { zone: "UTC", days: 7 })).toEqual(["No feedback in the last 7 days."]);
		expect(reportLines([], { zone: "UTC" })).toEqual(["No feedback yet."]);
	});
});

describe("the feedback report: the rows read from the store", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: DatabaseSync;

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
	});
	afterEach(() => scratch.remove());

	function seedCall(task: string, step: string, response: string | null): void {
		db.prepare(
			"INSERT INTO calls (task_id, step, side, mode, provider, model, request, response, cost, started_at, ended_at, gateway_decision) VALUES (?, ?, 'claude', 'claude', 'p', 'm', '{}', ?, 0, ?, ?, 'allowed')",
		).run(task, step, response, AT, AT);
	}

	it("gathers the task's kind, its origin and ask messages, its replies and its calls, oldest first", () => {
		createTask(db, { id: "7", plan: { kind: "food@1" }, at: AT });
		recordHistory(db, { chatId: 1, messageId: 5, fromYou: true, text: "2 eggs and toast", at: AT });
		recordHistory(db, { chatId: 1, messageId: 6, fromYou: false, text: "This meal: about 400 kcal", at: AT });
		recordMessage(db, { chatId: 1, messageId: 5, task: "7", role: "origin", kind: "food@1", at: AT });
		recordMessage(db, { chatId: 1, messageId: 6, task: "7", role: "reply", at: AT });
		seedCall("7", "read", "two eggs, one slice of toast");
		seedCall("7", "plan", null);
		recordFeedback(db, { chatId: 1, messageId: 11, taskId: "7", replyTo: 6, text: "the label is wrong", at: AT });
		recordFeedback(db, { chatId: 1, messageId: 12, taskId: undefined, text: "no task", at: AT });

		expect(gatherEntries(db, "")).toEqual([
			{
				id: 1,
				at: AT,
				text: "the label is wrong",
				taskId: "7",
				kind: "food@1",
				origins: ["2 eggs and toast"],
				replies: ["This meal: about 400 kcal"],
				calls: [
					{ step: "read", response: "two eggs, one slice of toast" },
					{ step: "plan", response: null },
				],
			},
			{ id: 2, at: AT, text: "no task", taskId: undefined, kind: undefined, origins: [], replies: [], calls: [] },
		]);
	});

	it("a task that has no kind, and no messages or calls, gathers as empty lists", () => {
		createTask(db, { id: "8", plan: {}, at: AT });
		recordFeedback(db, { chatId: 1, messageId: 13, taskId: "8", text: "bare", at: AT });
		expect(gatherEntries(db, "")).toEqual([
			{ id: 1, at: AT, text: "bare", taskId: "8", kind: undefined, origins: [], replies: [], calls: [] },
		]);
	});
});

describe("npm run feedback: what it runs and what it refuses", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: DatabaseSync;

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
		createTask(db, { id: "7", plan: { kind: "food@1" }, at: AT });
		recordFeedback(db, { chatId: 1, messageId: 11, taskId: "7", text: "fresh", at: "2026-12-19T08:00:00.000Z" });
		recordFeedback(db, { chatId: 1, messageId: 12, taskId: undefined, text: "old", at: "2026-11-01T08:00:00.000Z" });
	});
	afterEach(() => scratch.remove());

	// The report closes the database it opens, so each run opens its own connection to the same file.
	const base = { now: NOW, zone: "UTC", open: () => new DatabaseSync(join(scratch.folder, "test.db")) };

	it("inside Claude Code it refuses, says why on stderr, exits with 1, and opens nothing", () => {
		const open = vi.fn(() => db);
		const run = runFeedback([], { CLAUDECODE: "1" }, { ...base, open });
		expect(run).toEqual({
			lines: [],
			errors: ["npm run feedback shows your private messages: run it in your own terminal."],
			exitCode: 1,
		});
		expect(open).not.toHaveBeenCalled();
	});

	it("in your own terminal it prints the last 7 days, and no older entry", () => {
		expect(runFeedback([], {}, base)).toEqual({
			lines: ["#1 19/12/2026, 08:00 · task 7 (food@1)", "  you: fresh"],
			errors: [],
			exitCode: 0,
		});
	});

	it("--days sets the window, and --all shows every entry, oldest first", () => {
		const sixty = runFeedback(["--days", "60"], {}, base).lines.filter((line) => line.startsWith("#"));
		expect(sixty).toEqual(["#2 01/11/2026, 08:00 · no task", "#1 19/12/2026, 08:00 · task 7 (food@1)"]);
		const all = runFeedback(["--all"], {}, base).lines.filter((line) => line.startsWith("#"));
		expect(all).toHaveLength(2);
		expect(runFeedback(["--days", "1"], {}, base).lines).toEqual(["No feedback in the last 1 days."]);
	});

	it("a bad --days is an error, and nothing is read", () => {
		const open = vi.fn(() => db);
		const run = runFeedback(["--days", "soon"], {}, { ...base, open });
		expect(run.errors).toEqual(["--days takes a whole number of days, such as --days 3."]);
		expect(run.exitCode).toBe(1);
		expect(open).not.toHaveBeenCalled();
	});

	it("a database that is missing or at another version says what to do, and exits with 1", () => {
		const missing = runFeedback([], {}, { ...base, open: () => { throw new Error("store.missing"); } });
		expect(missing).toEqual({ lines: [], errors: ["The service has no database yet. Start it first: npm run deploy, then npm run status."], exitCode: 1 });
		const version = runFeedback([], {}, { ...base, open: () => { throw new Error("store.version_mismatch"); } });
		expect(version.errors).toEqual(["The service's database is at another version than this checkout. Deploy this checkout first: npm run deploy."]);
	});

	it("any other error from opening the database is thrown, not hidden", () => {
		expect(() => runFeedback([], {}, { ...base, open: () => { throw new Error("disk on fire"); } })).toThrow("disk on fire");
	});
});
