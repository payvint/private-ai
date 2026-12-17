import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import type { AnswerResult, Kind, LiveTask, Runtime } from "../../src/core/runtime/types.ts";
import { rememberMessage } from "../../src/channels/telegram/store.ts";
import { type Inbound, take } from "../../src/intake/take.ts";
import { createTask } from "../../src/store/tasks.ts";
import { questionLog } from "../../src/store/questions.ts";
import { recordMessage } from "../../src/store/origins.ts";
import type { Kinds, WorkflowDeps } from "../../src/workflows/deps.ts";
import { fakeLog, testDatabase } from "../channels/telegram/fakes.ts";
import { fakeChat } from "../workflows/fakes.ts";

const AT = "2026-12-15T08:00:00.000Z";
const NOW = Date.parse(AT);
const MINUTE = 60_000;

const kind = (name: string) => ({ name, version: 1, first: "start", phases: {} }) as unknown as Kind;
const amendKind = kind("weight-amend");
const kinds: Kinds = {
	reading: kind("reading"),
	trend: kind("trend"),
	weight: kind("weight"),
	amends: { "weight@1": amendKind, "weight-amend@1": amendKind },
};

/** A runtime that records what it was asked to start and answer; a refused answer is the outcome given. */
function recordingRuntime(outcome: AnswerResult = "delivered") {
	const started: Array<{ kind: string; input: Record<string, unknown> }> = [];
	const answers: Array<{ task: number; question: number; text: string }> = [];
	const runtime: Runtime = {
		async start(startKind: Kind, input: unknown) {
			started.push({ kind: startKind.name, input: input as Record<string, unknown> });
			return started.length;
		},
		async stop() {
			return "unknown";
		},
		async answer(task, question, text) {
			answers.push({ task, question, text });
			return outcome;
		},
		async live(): Promise<LiveTask[]> {
			return [];
		},
		async close() {},
	};
	return { runtime, started, answers };
}

function message(overrides: Partial<Inbound> = {}): Inbound {
	return { chatId: 1, messageId: 10, text: "hello", command: undefined, replyTo: undefined, sentAt: AT, ...overrides };
}

describe("taking a message: the binding rules and where each one sends the message", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: DatabaseSync;
	let chat: ReturnType<typeof fakeChat>;

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
		chat = fakeChat();
	});

	afterEach(() => {
		scratch.remove();
	});

	function depsWith(runtime: Runtime, ports: WorkflowDeps["ports"] = { notify: chat.notify }): WorkflowDeps {
		return {
			db,
			log: fakeLog(),
			gateway: () => {
				throw new Error("no gateway in this test");
			},
			now: () => new Date(NOW),
			ports,
			runtime: () => runtime,
		};
	}

	function decisionRows(): Array<{ task: string | null; rule: unknown }> {
		return db
			.prepare("SELECT task_id, detail FROM decisions WHERE kind = 'binding' ORDER BY id")
			.all()
			.map((row) => ({ task: row.task_id === null ? null : String(row.task_id), rule: (JSON.parse(String(row.detail)) as { rule: unknown }).rule }));
	}

	function seedTask(id: string, messageId: number, role: "origin" | "reply" = "origin", at = AT): void {
		createTask(db, { id, plan: {}, at });
		recordMessage(db, { chatId: 1, messageId, task: id, role, at });
	}

	/** A question the telegram chat sent for a task, asked at a time. */
	function sentQuestion(task: string, text: string, askedAt: string, messageId: number): number {
		createTask(db, { id: task, plan: {}, at: askedAt });
		const id = questionLog(db).asked(Number(task), "read", text, askedAt, ["first", "second"]);
		rememberMessage(db, 1, messageId, id, "question");
		return id;
	}

	it("a message with no text is said so, and nothing starts", async () => {
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: undefined, messageId: 10 }));
		expect(chat.sent).toEqual([{ chatId: 1, text: CONFIG.intake.unreadableText, replyTo: 10, markup: undefined }]);
		expect(recorder.started).toEqual([]);
		expect(decisionRows()).toEqual([]);
	});

	it("a message with no text is not said so when no channel is connected, and still starts nothing", async () => {
		const recorder = recordingRuntime();
		await expect(take(depsWith(recorder.runtime, {}), kinds, message({ text: undefined }))).resolves.toBeUndefined();
		expect(recorder.started).toEqual([]);
	});

	it("a reply to one task reads the message under that task, with the draft of its weight", async () => {
		seedTask("7", 5);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "70 kg", messageId: 11, replyTo: 5 }));
		expect(recorder.started).toHaveLength(1);
		expect(recorder.started[0]).toMatchObject({
			kind: "reading",
			input: {
				chatId: 1,
				messageId: 11,
				text: "70 kg",
				drafts: [{ kind: "weight", value: 70, unit: "kg", text: "70 kg" }],
				bound: { rule: "reply", task: "7" },
			},
		});
		expect(decisionRows()).toEqual([{ task: "7", rule: "reply" }]);
	});

	it("a reply to a message of several tasks is reported as ambiguous, and nothing starts", async () => {
		seedTask("7", 5);
		seedTask("8", 5);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ messageId: 11, replyTo: 5 }));
		expect(chat.sent).toEqual([{ chatId: 1, text: CONFIG.intake.ambiguousText, replyTo: 11, markup: undefined }]);
		expect(recorder.started).toEqual([]);
		expect(decisionRows()).toEqual([{ task: null, rule: "several" }]);
	});

	it("a reply to several tasks, with no channel connected, is not an error", async () => {
		seedTask("7", 5);
		seedTask("8", 5);
		const recorder = recordingRuntime();
		await expect(take(depsWith(recorder.runtime, {}), kinds, message({ replyTo: 5 }))).resolves.toBeUndefined();
		expect(recorder.started).toEqual([]);
	});

	it("/trend starts the trend workflow, and another command reads the message with its name", async () => {
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "/trend weight", command: "trend", messageId: 11 }));
		expect(recorder.started[0]).toMatchObject({ kind: "trend", input: { bound: { rule: "command", command: "trend" } } });
		await take(depsWith(recorder.runtime), kinds, message({ text: "/weight 70", command: "weight", messageId: 12 }));
		expect(recorder.started[1]).toMatchObject({ kind: "reading", input: { bound: { rule: "command", command: "weight" } } });
	});

	it("the one question sent within the window gets the message as its answer, and the task is told", async () => {
		sentQuestion("3", "Which one?", new Date(NOW - 5 * MINUTE).toISOString(), 50);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "first", messageId: 12 }));
		expect(recorder.answers).toEqual([{ task: 3, question: 1, text: "first" }]);
		expect(recorder.started).toEqual([]);
		expect(chat.sent).toEqual([{ chatId: 1, text: CONFIG.telegram.noteText, replyTo: 12, markup: undefined }]);
		expect(decisionRows()).toEqual([{ task: "3", rule: "answer" }]);
	});

	it("a question asked before the window does not take the message", async () => {
		sentQuestion("3", "Which one?", new Date(NOW - 11 * MINUTE).toISOString(), 50);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "first" }));
		expect(recorder.answers).toEqual([]);
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "read" } } }]);
	});

	it("two questions open at once are not one answer: the message is read", async () => {
		sentQuestion("3", "Which one?", new Date(NOW - MINUTE).toISOString(), 50);
		sentQuestion("4", "Which other one?", new Date(NOW - MINUTE).toISOString(), 51);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "first" }));
		expect(recorder.answers).toEqual([]);
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "read" } } }]);
	});

	it("an answer the task refuses says the question is closed, and with no channel nothing is said", async () => {
		sentQuestion("3", "Which one?", new Date(NOW - MINUTE).toISOString(), 50);
		const recorder = recordingRuntime("refused");
		await take(depsWith(recorder.runtime), kinds, message({ text: "first", messageId: 12 }));
		expect(chat.sent).toEqual([{ chatId: 1, text: CONFIG.telegram.noAnswerText, replyTo: 12, markup: undefined }]);
		expect(recorder.answers).toHaveLength(1);

		questionLog(db).answered(3, 1, "first", AT);
		sentQuestion("4", "Another?", new Date(NOW - MINUTE).toISOString(), 51);
		const quiet = recordingRuntime("refused");
		await expect(take(depsWith(quiet.runtime, {}), kinds, message({ text: "second" }))).resolves.toBeUndefined();
		expect(quiet.answers).toEqual([{ task: 4, question: 2, text: "second" }]);
	});

	/** A task started as a kind, such as "weight@1", with its origin message. */
	function seedKind(id: string, label: string, messageId: number, at = AT): void {
		createTask(db, { id, plan: { kind: label }, at });
		recordMessage(db, { chatId: 1, messageId, task: id, role: "origin", kind: label, at });
	}

	it("a reply to a weight's reply starts an amendment of that weight, with the follow-up as its origin", async () => {
		seedKind("7", "weight@1", 5);
		recordMessage(db, { chatId: 1, messageId: 6, task: "7", role: "reply", at: AT });
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "no, 72.0", messageId: 11, replyTo: 6 }));
		expect(recorder.started).toEqual([
			{ kind: "weight-amend", input: { chatId: 1, messageId: 11, text: "no, 72.0", sentAt: AT, amends: "7", rule: "reply" } },
		]);
		expect(decisionRows()).toEqual([{ task: "7", rule: "reply" }]);
		const origin = db.prepare("SELECT role, kind FROM task_messages WHERE message_id = 11").get();
		expect(origin).toEqual({ role: "origin", kind: "weight-amend@1" });
	});

	it("a reply to a trend's reply is read as a new message, since a trend has no amendment", async () => {
		seedKind("7", "trend@2", 5);
		recordMessage(db, { chatId: 1, messageId: 6, task: "7", role: "reply", at: AT });
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "no, 72.0", messageId: 11, replyTo: 6 }));
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "reply", task: "7" } } }]);
	});

	it("a message within the window after a weight task is an amendment of it, when its kind is amendable", async () => {
		seedKind("9", "weight@1", 6);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "no, 72.0", messageId: 12 }));
		expect(recorder.started).toMatchObject([{ kind: "weight-amend", input: { amends: "9" } }]);
		expect(decisionRows()).toEqual([{ task: "9", rule: "recent" }]);
	});

	it("a message after the window, or after a task whose kind does not amend, is read as a new message", async () => {
		seedKind("9", "weight@1", 6, new Date(NOW - 11 * MINUTE).toISOString());
		seedKind("10", "trend@2", 7);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "more" }));
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "read" } } }]);
	});

	it("a task with no kind in its plan is never amended", async () => {
		seedTask("9", 6);
		db.prepare("UPDATE task_messages SET kind = 'weight@1' WHERE task_id = '9'").run();
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "more", messageId: 11, replyTo: 6 }));
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "reply", task: "9" } } }]);
	});
});
