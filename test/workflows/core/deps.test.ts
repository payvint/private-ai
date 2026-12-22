import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTask } from "../../../src/store/tasks.ts";
import { say, summarize, type WorkflowDeps } from "../../../src/workflows/core/deps.ts";
import { fakeLog, testDatabase } from "../../channels/telegram/fakes.ts";
import { fakeChat, gatewayFor, localModel } from "../fakes.ts";

const NOW = new Date(Date.UTC(2026, 11, 15, 8));

describe("what the workflows share", () => {
	let scratch: ReturnType<typeof testDatabase>;
	beforeEach(() => {
		scratch = testDatabase();
	});
	afterEach(() => scratch.remove());

	function depsWith(notify: WorkflowDeps["ports"]): WorkflowDeps {
		const model = localModel([]);
		return {
			db: scratch.db,
			log: fakeLog(),
			gateway: () => gatewayFor(scratch.db, model.local, () => NOW),
			now: () => NOW,
			ports: notify,
			runtime: () => {
				throw new Error("not used here");
			},
		};
	}

	it("a reply with no channel connected is an error, not a message nobody sent", async () => {
		await expect(say(depsWith({}), 1, { chatId: 1, messageId: 2 }, "hi")).rejects.toThrow("no channel is connected");
	});

	it("a reply is sent to the message and recorded under its task", async () => {
		createTask(scratch.db, { id: "1", plan: {}, at: NOW.toISOString() });
		const chat = fakeChat();
		await say(depsWith({ notify: chat.notify }), 1, { chatId: 1, messageId: 2 }, "hi");
		expect(chat.sent[0]).toMatchObject({ chatId: 1, text: "hi", replyTo: 2 });
		expect(scratch.db.prepare("SELECT task_id, role FROM task_messages").all()).toEqual([{ task_id: "1", role: "reply" }]);
	});

	it("a task's close writes its summary once, so a close that runs again leaves the first one", () => {
		createTask(scratch.db, { id: "3", plan: {}, at: NOW.toISOString() });
		summarize(depsWith({}), 3, "first");
		summarize(depsWith({}), 3, "second");
		expect(scratch.db.prepare("SELECT body, label FROM task_summaries").all()).toEqual([{ body: "first", label: "private" }]);
	});
});
