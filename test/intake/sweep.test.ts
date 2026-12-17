import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../../src/channels/telegram/api.ts";
import { pairChat } from "../../src/channels/telegram/pairing.ts";
import type { Routes } from "../../src/channels/telegram/route.ts";
import type { Runtime } from "../../src/core/runtime/types.ts";
import { startSweeper, sweepPaired, sweepQuestions } from "../../src/intake/sweep.ts";
import { questionLog } from "../../src/store/questions.ts";
import { createTask } from "../../src/store/tasks.ts";
import { fakeLog, testDatabase } from "../channels/telegram/fakes.ts";
import { fakeChat, type Sent } from "../workflows/fakes.ts";

const AT = "2026-12-15T08:00:00.000Z";

describe("a question answered while the sweep sends the one before it", () => {
	it("is not counted as sent", async () => {
		const scratch = testDatabase();
		try {
			const db = scratch.db;
			const chat = fakeChat();
			createTask(db, { id: "1", plan: {}, at: AT });
			createTask(db, { id: "2", plan: {}, at: AT });
			questionLog(db).asked(1, "read", "First?", AT, ["a"]);
			questionLog(db).asked(2, "read", "Second?", AT, ["b"]);
			const api = {
				sendMessage: async (chatId: number, text: string, options?: { replyTo?: number; markup?: unknown }) => {
					questionLog(db).answered(2, 2, "answered by the user", AT);
					return chat.api.sendMessage(chatId, text, options);
				},
			} as unknown as Api;
			const routes: Routes = { api, db, runtime: undefined as unknown as Runtime, settingsPath: "", photosFolder: "", maxFileBytes: 0, onMessage: async () => undefined };
			expect(await sweepQuestions(routes, 1)).toBe(1);
			expect(chat.sent.map((sent) => sent.text)).toEqual(["First?"]);
		} finally {
			scratch.remove();
		}
	});
});

describe("sending the questions the tasks ask", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: DatabaseSync;
	let chat: ReturnType<typeof fakeChat>;
	let routes: Routes;
	let settings: string;

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
		chat = fakeChat();
		settings = `${scratch.folder}/settings.json`;
		routes = { api: chat.api, db, runtime: undefined as unknown as Runtime, settingsPath: settings, photosFolder: "", maxFileBytes: 0, onMessage: async () => undefined };
		createTask(db, { id: "1", plan: {}, at: AT });
		questionLog(db).asked(1, "read", "Which one?", AT, ["first", "second"]);
	});
	afterEach(() => scratch.remove());

	it("a sweep sends each unsent question once, to the paired chat", async () => {
		pairChat(settings, 7);
		expect(await sweepPaired(routes, settings)).toBe(1);
		expect(await sweepPaired(routes, settings)).toBe(0);
		expect(chat.sent).toHaveLength(1);
		expect(chat.sent[0]).toMatchObject({ chatId: 7, text: "Which one?" });
	});

	it("with no chat paired, nothing is sent", async () => {
		expect(await sweepPaired(routes, settings)).toBe(0);
		expect(chat.sent).toEqual([]);
	});

	it("a question whose task has no origin is sent without a reply target", async () => {
		expect(await sweepQuestions(routes, 7)).toBe(1);
		expect(chat.sent[0]).toMatchObject({ replyTo: undefined });
	});

	it("the sweeper sends on each tick, sends nothing while paused, and goes on after a resume", async () => {
		vi.useFakeTimers();
		try {
			pairChat(settings, 7);
			const sweeper = startSweeper({ routes, settingsPath: settings, log: fakeLog(), everyMs: 1000 });
			await vi.advanceTimersByTimeAsync(1000);
			expect(chat.sent).toHaveLength(1);
			createTask(db, { id: "2", plan: {}, at: AT });
			questionLog(db).asked(2, "read", "Again?", AT, ["a", "b"]);
			sweeper.pause();
			await vi.advanceTimersByTimeAsync(1000);
			expect(chat.sent).toHaveLength(1);
			sweeper.resume();
			await vi.advanceTimersByTimeAsync(1000);
			expect(chat.sent.map((sent: Sent) => sent.text)).toEqual(["Which one?", "Again?"]);
			await sweeper.stop();
		} finally {
			vi.useRealTimers();
		}
	});

	it("a failed send is logged, and the next tick sends the question", async () => {
		vi.useFakeTimers();
		try {
			pairChat(settings, 7);
			let failures = 1;
			const flaky = {
				sendMessage: (chatId: number, text: string, options: { replyTo?: number; markup?: unknown }) => {
					if (failures > 0) {
						failures -= 1;
						return Promise.reject(new Error("network down"));
					}
					return chat.api.sendMessage(chatId, text, options);
				},
			} as unknown as Api;
			const log = fakeLog();
			const sweeper = startSweeper({ routes: { ...routes, api: flaky }, settingsPath: settings, log, everyMs: 1000 });
			await vi.advanceTimersByTimeAsync(1000);
			expect(log.events[0]).toMatchObject({ level: "warn", component: "intake" });
			expect(chat.sent).toHaveLength(0);
			await vi.advanceTimersByTimeAsync(1000);
			expect(chat.sent).toHaveLength(1);
			await sweeper.stop();
		} finally {
			vi.useRealTimers();
		}
	});
});
