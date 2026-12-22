import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import type { Kind, LiveTask, Runtime } from "../../src/core/runtime/types.ts";
import { type Inbound, take } from "../../src/intake/take.ts";
import { createTask } from "../../src/store/tasks.ts";
import { recordMessage } from "../../src/store/origins.ts";
import type { WorkflowDeps } from "../../src/workflows/core/deps.ts";
import type { Registry } from "../../src/workflows/core/module.ts";
import { commandsOf } from "../../src/workflows/core/registry.ts";
import { WORKFLOWS } from "../../src/workflows/index.ts";
import { fakeLog, testDatabase } from "../channels/telegram/fakes.ts";
import { fakeChat } from "../workflows/fakes.ts";

const AT = "2026-12-15T08:00:00.000Z";
const NOW = Date.parse(AT);
const MINUTE = 60_000;

const kind = (name: string, version = 1) => ({ name, version, first: "start", phases: {} }) as unknown as Kind;
const readerKind = kind("weight", 2);
/** The registry over fake kinds: a label is a kind of its name and version, and the commands are the workflows' own. */
const kinds: Registry = {
	reading: kind("reading"),
	kindOf: (label) => {
		const [name = "", version] = label.split("@");
		return kind(name, Number(version));
	},
	commands: commandsOf(WORKFLOWS),
	parts: new Map(),
	amends: { "weight@1": readerKind, "weight@2": readerKind },
};

/** A runtime that records what it was asked to start. */
function recordingRuntime() {
	const started: Array<{ kind: string; input: Record<string, unknown> }> = [];
	const runtime: Runtime = {
		async start(startKind: Kind, input: unknown) {
			started.push({ kind: startKind.name, input: input as Record<string, unknown> });
			return started.length;
		},
		async stop() {
			return "unknown";
		},
		async answer() {
			return "delivered";
		},
		async live(): Promise<LiveTask[]> {
			return [];
		},
		async close() {},
	};
	return { runtime, started };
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

	/** A task started as a kind, such as "weight@1", with its origin message. */
	function seedKind(id: string, label: string, messageId: number, at = AT): void {
		createTask(db, { id, plan: { kind: label }, at });
		recordMessage(db, { chatId: 1, messageId, task: id, role: "origin", kind: label, at });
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

	it("a reply to a task that is not amended is read as a new message, with the reply as its bound", async () => {
		seedTask("7", 5);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "70 kg", messageId: 11, replyTo: 5 }));
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { chatId: 1, messageId: 11, text: "70 kg", bound: { rule: "reply" } } }]);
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

	it("/trend starts the trend workflow, and /weight the weight reader; another command reads the message with its name", async () => {
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "/trend weight", command: "trend", messageId: 11 }));
		expect(recorder.started[0]).toMatchObject({ kind: "trend", input: { bound: { rule: "command", command: "trend" } } });
		await take(depsWith(recorder.runtime), kinds, message({ text: "/weight 70", command: "weight", messageId: 12 }));
		expect(recorder.started[1]).toMatchObject({ kind: "weight", input: { text: "70", message: "70", rule: "command" } });
		await take(depsWith(recorder.runtime), kinds, message({ text: "/plan rice", command: "plan", messageId: 13 }));
		expect(recorder.started[2]).toMatchObject({ kind: "reading", input: { bound: { rule: "command", command: "plan" } } });
	});

	it("/food starts the food plan with the words after the command, as its message", async () => {
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "/food 2 eggs and toast", command: "food", messageId: 13 }));
		expect(recorder.started[0]).toMatchObject({ kind: "food", input: { text: "2 eggs and toast", message: "2 eggs and toast", rule: "command" } });
	});

	it("/profile starts the goal plan with the words after the command and after goal, as its message", async () => {
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "/profile goal half marathon in 1:45", command: "profile", messageId: 13 }));
		expect(recorder.started[0]).toMatchObject({ kind: "goal", input: { text: "half marathon in 1:45", message: "half marathon in 1:45", rule: "command" } });
		await take(depsWith(recorder.runtime), kinds, message({ text: "/profile", command: "profile", messageId: 14 }));
		expect(recorder.started[1]).toMatchObject({ kind: "goal", input: { text: "", rule: "command" } });
	});

	it("a message sent soon after a weight, with no reply, is read by the router, not bound to the weight by timing", async () => {
		seedKind("9", "weight@2", 6);
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "no 72", messageId: 12, sentAt: new Date(NOW + MINUTE).toISOString() }));
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "read" } } }]);
		expect(decisionRows()).toEqual([{ task: null, rule: "read" }]);
	});

	it("a reply to a weight's reply starts an amendment of that weight, with the reply as its origin", async () => {
		seedKind("7", "weight@1", 5);
		recordMessage(db, { chatId: 1, messageId: 6, task: "7", role: "reply", at: AT });
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "no, 72.0", messageId: 11, replyTo: 6 }));
		expect(recorder.started).toEqual([
			{ kind: "weight", input: { chatId: 1, messageId: 11, text: "no, 72.0", message: "no, 72.0", sentAt: AT, replyTo: 6, rule: "reply" } },
		]);
		expect(decisionRows()).toEqual([{ task: "7", rule: "reply" }]);
		const origin = db.prepare("SELECT role, kind FROM task_messages WHERE message_id = 11").get();
		expect(origin).toEqual({ role: "origin", kind: "weight@2" });
	});

	it("a reply to a trend's reply is read as a new message, since a trend has no amendment", async () => {
		seedKind("7", "trend@2", 5);
		recordMessage(db, { chatId: 1, messageId: 6, task: "7", role: "reply", at: AT });
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "no, 72.0", messageId: 11, replyTo: 6 }));
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "reply" } } }]);
	});

	it("a task with no kind in its plan is never amended", async () => {
		seedTask("9", 6);
		db.prepare("UPDATE task_messages SET kind = 'weight@1' WHERE task_id = '9'").run();
		const recorder = recordingRuntime();
		await take(depsWith(recorder.runtime), kinds, message({ text: "more", messageId: 11, replyTo: 6 }));
		expect(recorder.started).toMatchObject([{ kind: "reading", input: { bound: { rule: "reply" } } }]);
	});

	describe("/feedback", () => {
		const EMPTY = "Write your feedback after /feedback, such as: /feedback the label of this meal is wrong. Reply to my message to point at it.";
		const SENT_AT = "2026-12-15T08:05:00.000Z";
		const feedbackRows = () => db.prepare("SELECT task_id, chat_id, message_id, reply_to, text, at FROM feedback ORDER BY id").all();

		/** A reply the bot sent for a task, in chat 1, as a message ID. */
		function seedReply(task: string, messageId: number, at = AT): void {
			recordMessage(db, { chatId: 1, messageId, task, role: "reply", at });
		}

		it("a feedback reply to a reply is stored with the task of that reply, and the message it replies to; Noted is sent, and nothing starts", async () => {
			seedTask("7", 5);
			seedReply("7", 6);
			const recorder = recordingRuntime();
			await take(depsWith(recorder.runtime), kinds, message({ text: "/feedback the label is wrong", command: "feedback", messageId: 11, replyTo: 6, sentAt: SENT_AT }));
			expect(recorder.started).toEqual([]);
			expect(chat.sent).toEqual([{ chatId: 1, text: "Noted", replyTo: 11, markup: undefined }]);
			expect(feedbackRows()).toEqual([{ task_id: "7", chat_id: 1, message_id: 11, reply_to: 6, text: "the label is wrong", at: SENT_AT }]);
			expect(decisionRows()).toEqual([{ task: null, rule: "feedback" }]);
		});

		it("a feedback message that is not a reply is stored with the last task that had a reply in the chat", async () => {
			seedTask("7", 5);
			seedReply("7", 6, AT);
			seedTask("8", 8);
			seedReply("8", 9, "2026-12-15T08:02:00.000Z");
			const recorder = recordingRuntime();
			await take(depsWith(recorder.runtime), kinds, message({ text: "/feedback the meal was wrong", command: "feedback", messageId: 11, sentAt: SENT_AT }));
			expect(feedbackRows()).toEqual([{ task_id: "8", chat_id: 1, message_id: 11, reply_to: null, text: "the meal was wrong", at: SENT_AT }]);
			expect(chat.sent.map((item) => item.text)).toEqual(["Noted"]);
		});

		it("a reply to a message that belongs to two tasks is stored with no task, and keeps the message it replies to", async () => {
			seedTask("7", 5);
			seedTask("8", 5);
			const recorder = recordingRuntime();
			await take(depsWith(recorder.runtime), kinds, message({ text: "/feedback wrong", command: "feedback", messageId: 11, replyTo: 5, sentAt: SENT_AT }));
			expect(feedbackRows()).toEqual([{ task_id: null, chat_id: 1, message_id: 11, reply_to: 5, text: "wrong", at: SENT_AT }]);
			expect(recorder.started).toEqual([]);
		});

		it("a reply to task A's message is stored with A, even when task B replied last in the chat", async () => {
			seedTask("7", 5);
			seedReply("7", 6, AT);
			seedTask("8", 8);
			seedReply("8", 9, "2026-12-15T08:02:00.000Z");
			const recorder = recordingRuntime();
			await take(depsWith(recorder.runtime), kinds, message({ text: "/feedback A is wrong", command: "feedback", messageId: 11, replyTo: 6, sentAt: SENT_AT }));
			expect(feedbackRows()).toEqual([{ task_id: "7", chat_id: 1, message_id: 11, reply_to: 6, text: "A is wrong", at: SENT_AT }]);
			expect(recorder.started).toEqual([]);
		});

		it("a reply to a message of two tasks is stored with no task, even when a later task C replied last in the chat", async () => {
			seedTask("7", 5);
			seedTask("8", 5);
			seedTask("9", 20);
			seedReply("9", 21, "2026-12-15T08:03:00.000Z");
			const recorder = recordingRuntime();
			await take(depsWith(recorder.runtime), kinds, message({ text: "/feedback two tasks", command: "feedback", messageId: 11, replyTo: 5, sentAt: SENT_AT }));
			expect(feedbackRows()).toEqual([{ task_id: null, chat_id: 1, message_id: 11, reply_to: 5, text: "two tasks", at: SENT_AT }]);
			expect(recorder.started).toEqual([]);
		});

		it("feedback with no task at all is stored with no task", async () => {
			const recorder = recordingRuntime();
			await take(depsWith(recorder.runtime), kinds, message({ text: "/feedback hello", command: "feedback", messageId: 11, sentAt: SENT_AT }));
			expect(feedbackRows()).toEqual([{ task_id: null, chat_id: 1, message_id: 11, reply_to: null, text: "hello", at: SENT_AT }]);
		});

		it("empty words store nothing, and say how to send feedback; nothing starts", async () => {
			seedTask("7", 5);
			seedReply("7", 6);
			const recorder = recordingRuntime();
			await take(depsWith(recorder.runtime), kinds, message({ text: "/feedback   ", command: "feedback", messageId: 11, replyTo: 6, sentAt: SENT_AT }));
			expect(feedbackRows()).toEqual([]);
			expect(chat.sent).toEqual([{ chatId: 1, text: EMPTY, replyTo: 11, markup: undefined }]);
			expect(recorder.started).toEqual([]);
		});

		it("the same message taken twice is stored once, and Noted is sent once", async () => {
			seedTask("7", 5);
			seedReply("7", 6);
			const recorder = recordingRuntime();
			const feedback = message({ text: "/feedback again", command: "feedback", messageId: 11, replyTo: 6, sentAt: SENT_AT });
			await take(depsWith(recorder.runtime), kinds, feedback);
			await take(depsWith(recorder.runtime), kinds, feedback);
			expect(feedbackRows()).toHaveLength(1);
			expect(chat.sent.map((item) => item.text)).toEqual(["Noted"]);
		});
	});
});
