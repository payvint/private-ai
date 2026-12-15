import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TelegramError } from "../../../src/channels/telegram/api.ts";
import { pairChat, readSettings, startPairing } from "../../../src/channels/telegram/pairing.ts";
import { type Poller, type PollOptions, startPoller } from "../../../src/channels/telegram/poll.ts";
import type { TgUpdate } from "../../../src/channels/telegram/types.ts";
import { nextOffset, pendingRows } from "../../../src/channels/telegram/store.ts";
import { FakeTelegram, fakeLog, testDatabase, textUpdate, waitFor } from "./fakes.ts";

const NOW = () => new Date("2026-12-14T10:00:00.000Z");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the poller", () => {
	let t: ReturnType<typeof testDatabase>;
	let api: FakeTelegram;
	let log: ReturnType<typeof fakeLog>;
	let settingsPath: string;

	beforeEach(() => {
		t = testDatabase();
		api = new FakeTelegram();
		log = fakeLog();
		settingsPath = join(t.folder, "config", "settings.json");
	});
	afterEach(() => t.remove());

	function options(handle: PollOptions["handle"], overrides: Partial<PollOptions> = {}): PollOptions {
		return {
			api,
			db: t.db,
			settingsPath,
			now: NOW,
			log,
			timeoutSeconds: 0,
			allowedUpdates: ["message", "callback_query"],
			retryMs: 1,
			maxRetryMs: 4,
			maxAttempts: 2,
			handle,
			...overrides,
		};
	}

	const paired = () => pairChat(settingsPath, 1);

	it("saves each update, handles them in order, and confirms the offset on the next call", async () => {
		paired();
		const handled: number[] = [];
		const poller = startPoller(options(async (row) => {
			handled.push(row.updateId);
		}));
		api.push(textUpdate(2, 1, "b"), textUpdate(1, 1, "a"));
		await waitFor(() => handled.length === 2 && api.asked.includes(3));
		await poller.stop();
		expect(handled).toEqual([1, 2]);
		expect(api.asked[0]).toBeUndefined();
		expect(pendingRows(t.db)).toEqual([]);
	});

	it("a stranger's update moves the offset, and its text is never kept", async () => {
		paired();
		const handled: number[] = [];
		const poller = startPoller(options(async (row) => {
			handled.push(row.updateId);
		}));
		api.push(textUpdate(5, 999, "secret"), textUpdate(6, 1, "hi"));
		await waitFor(() => handled.includes(6) && api.asked.includes(7));
		await poller.stop();
		expect(handled).toEqual([6]);
		expect(t.db.prepare("SELECT body FROM telegram_updates WHERE update_id = 5").get()).toEqual({ body: "" });
	});

	it("a crash after the save and before any update is handled loses nothing and doubles nothing", async () => {
		paired();
		let crashed = false;
		const first = startPoller(
			options(
				async (row) => {
					if (!crashed && row.updateId === 1) {
						crashed = true;
						throw new Error("crash");
					}
				},
				{ retryMs: 10000, maxRetryMs: 10000 },
			),
		);
		api.push(textUpdate(1, 1, "a"), textUpdate(2, 1, "b"), textUpdate(3, 1, "c"));
		await waitFor(() => crashed);
		await first.stop();
		expect(pendingRows(t.db).map((row) => row.updateId)).toEqual([1, 2, 3]);
		expect(nextOffset(t.db)).toBe(4);

		const handled: number[] = [];
		const second = startPoller(options(async (row) => {
			handled.push(row.updateId);
		}));
		await waitFor(() => handled.length === 3);
		await second.stop();
		expect(handled).toEqual([1, 2, 3]);
		expect(api.asked.at(-1)).toBe(4);
	});

	it("a handler that fails is retried, and given up at the cap so it does not block the rest", async () => {
		paired();
		const handled: number[] = [];
		const poller = startPoller(options(async (row) => {
			if (row.updateId === 1) throw new Error("bad");
			handled.push(row.updateId);
		}));
		api.push(textUpdate(1, 1, "x"), textUpdate(2, 1, "y"));
		await waitFor(() => handled.includes(2) && pendingRows(t.db).length === 0);
		await poller.stop();
		expect(handled).toEqual([2]);
		expect(log.events.some((event) => event.code === "telegram.gave_up")).toBe(true);
		expect(log.events.some((event) => event.code === "telegram.failed")).toBe(true);
	});

	it("a handler that fails after its effect is run again: at least once, never lost", async () => {
		paired();
		const effects: number[] = [];
		const poller = startPoller(options(async (row) => {
			effects.push(row.updateId);
			if (effects.length === 1) throw new Error("crash after the reply");
		}));
		api.push(textUpdate(1, 1, "x"));
		await waitFor(() => effects.length === 2 && pendingRows(t.db).length === 0);
		await poller.stop();
		expect(effects).toEqual([1, 1]);
	});

	it("pause stops asking for updates until resume", async () => {
		paired();
		const poller = startPoller(options(async () => undefined));
		poller.pause();
		await sleep(15);
		const before = api.asked.length;
		await sleep(20);
		expect(api.asked.length).toBe(before);
		poller.resume();
		await waitFor(() => api.asked.length > before);
		await poller.stop();
	});

	it("a Telegram retry time is waited out, and its code is logged", async () => {
		paired();
		api.failures.push(new TelegramError("telegram.api.429", 0));
		const poller = startPoller(options(async () => undefined));
		await waitFor(() => log.events.some((event) => event.code === "telegram.api.429"));
		await waitFor(() => api.asked.length >= 2);
		await poller.stop();
		expect(nextOffset(t.db)).toBeUndefined();
	});

	it("stop cancels a waiting poll, and nothing is asked afterwards", async () => {
		paired();
		const poller = startPoller(options(async () => undefined));
		await waitFor(() => api.asked.length > 0);
		await poller.stop();
		const count = api.asked.length;
		await sleep(15);
		expect(api.asked.length).toBe(count);
	});

	it("a wrong try from a stranger while a code is open is counted", async () => {
		startPairing(settingsPath, NOW());
		const poller = startPoller(options(async () => undefined));
		api.push(textUpdate(3, 999, "guess"));
		await waitFor(() => readSettings(settingsPath).telegram?.pending?.attempts === 1);
		await poller.stop();
	});

	it("a pause that lands while a poll waits holds: what the poll returns is not saved, and it is handled after resume", async () => {
		paired();
		const handled: number[] = [];
		const update = textUpdate(1, 1, "a");
		const gate: { release?: (updates: TgUpdate[]) => void } = {};
		let calls = 0;
		const real = api.getUpdates.bind(api);
		api.getUpdates = (offset, timeout, allowed, signal) => {
			calls += 1;
			if (calls === 1) {
				return new Promise<TgUpdate[]>((resolve) => {
					gate.release = resolve;
				});
			}
			return real(offset, timeout, allowed, signal);
		};
		api.push(update);
		const poller = startPoller(options(async (row) => {
			handled.push(row.updateId);
		}));
		await waitFor(() => gate.release !== undefined);
		poller.pause();
		gate.release?.([update]);
		await sleep(10);
		expect(handled).toEqual([]);
		expect(pendingRows(t.db)).toEqual([]);
		expect(nextOffset(t.db)).toBeUndefined();
		poller.resume();
		await waitFor(() => handled.length === 1);
		await poller.stop();
		expect(handled).toEqual([1]);
	});

	it("a pause that lands while pending updates are handled stops the rest until resume", async () => {
		paired();
		const handled: number[] = [];
		const holder: { poller?: Poller } = {};
		holder.poller = startPoller(options(async (row) => {
			handled.push(row.updateId);
			if (row.updateId === 1) holder.poller?.pause();
		}));
		api.push(textUpdate(1, 1, "a"), textUpdate(2, 1, "b"));
		await waitFor(() => handled.length === 1);
		await sleep(10);
		expect(handled).toEqual([1]);
		expect(pendingRows(t.db).map((row) => row.updateId)).toEqual([2]);
		holder.poller.resume();
		await waitFor(() => handled.length === 2);
		await holder.poller.stop();
		expect(handled).toEqual([1, 2]);
	});
});
