import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { numbersIn, numbersOutside, replyFor } from "../../../src/workflows/core/reply.ts";
import type { WorkflowDeps } from "../../../src/workflows/core/deps.ts";
import { fakeLog, testDatabase } from "../../channels/telegram/fakes.ts";
import { fakeChat, gatewayFor, localModel } from "../fakes.ts";

const NOW = new Date(Date.UTC(2026, 11, 15, 8));

describe("the numbers in a reply", () => {
	it("reads thousands commas, decimal commas, signs and dates as code would", () => {
		expect(numbersIn("1,480 kcal")).toEqual([1480]);
		expect(numbersIn("70,2 kg")).toEqual([70.2]);
		expect(numbersIn("change -0.3 kg, 7-day")).toEqual([0.3, 7]);
		expect(numbersIn("on 2026-12-15")).toEqual([2026, 12, 15]);
		expect(numbersIn("no numbers here")).toEqual([]);
	});

	it("finds the numbers a text has that the facts do not", () => {
		expect(numbersOutside("You are at 70.2 kg, 12 times", [70.2])).toEqual([12]);
		expect(numbersOutside("70.2 and 70.2", [70.2])).toEqual([]);
	});
});

describe("the reply op", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: DatabaseSync;

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
		createTask(db, { id: "7", plan: {}, at: NOW.toISOString() });
	});
	afterEach(() => scratch.remove());

	function depsWith(replies: Array<object | string>) {
		const model = localModel(replies);
		const log = fakeLog();
		const chat = fakeChat();
		const deps: WorkflowDeps = {
			db,
			log,
			gateway: () => gatewayFor(db, model.local, () => NOW),
			now: () => NOW,
			ports: { notify: chat.notify },
			runtime: () => {
				throw new Error("not used by the reply op");
			},
		};
		return { deps, model, log };
	}

	const input = (facts: string[]) => ({ chatId: 1, messageId: 10, task: 7, workflow: "weight", facts, brief: "70.2 kg today" });

	it("a reply that uses only the facts' numbers is the reply, after one model call", async () => {
		const { deps, model } = depsWith([{ reply: "Got it: 70.2 kg today." }]);
		expect(await replyFor(deps, input(["Got it: 70.2 kg today"]))).toBe("Got it: 70.2 kg today.");
		expect(model.calls).toHaveLength(1);
	});

	it("a reply with a number the facts do not have is written again, with that number named", async () => {
		const { deps, model, log } = depsWith([{ reply: "You are at 72 kg." }, { reply: "You are at 70.2 kg." }]);
		expect(await replyFor(deps, input(["Got it: 70.2 kg today"]))).toBe("You are at 70.2 kg.");
		expect(model.calls).toHaveLength(2);
		expect(model.calls[1]?.items.map((item) => item.text).join("\n")).toContain("not in the facts: 72");
		expect(log.events).toEqual([expect.objectContaining({ level: "warn", component: "reply", code: "reply.numbers" })]);
	});

	it("when the second reply also has a number the facts do not have, code writes the reply from the facts, and keeps a lesson candidate", async () => {
		const { deps } = depsWith([{ reply: "You are at 72 kg." }, { reply: "Thanks, 71 kg." }]);
		expect(await replyFor(deps, input(["Got it: 70.2 kg today"]))).toBe("Got it: 70.2 kg today");
		const lessons = db.prepare("SELECT workflow, body FROM lesson_candidates").all();
		expect(lessons).toEqual([{ workflow: "weight", body: "The reply used numbers the facts do not have: 71." }]);
	});

	it("when the model gives no reply at all, code writes the reply from the facts, with no lesson candidate", async () => {
		const { deps } = depsWith([]);
		expect(await replyFor(deps, input(["Got it: 70.2 kg today"]))).toBe("Got it: 70.2 kg today");
		expect(db.prepare("SELECT count(*) AS n FROM lesson_candidates").get()?.n).toBe(0);
	});

	it("keeps the config's number of tries", () => {
		expect(CONFIG.reply.attempts).toBe(2);
	});
});
