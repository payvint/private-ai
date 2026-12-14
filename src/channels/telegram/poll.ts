/**
 * The poller (ticket 11): the service's only Telegram loop. Each cycle asks for updates from the saved offset, saves what
 * came back with the next offset in one transaction, then handles the pending updates in update-ID order. The offset is
 * confirmed by the next call, so a crash between save and confirm repeats the call and the saved rows dedupe it.
 */
import type { DatabaseSync } from "node:sqlite";
import type { AppLog } from "../../log/app-log.ts";
import { type Api, errorCode, TelegramError } from "./api.ts";
import { decide } from "./ingest.ts";
import { countAttempt, readSettings } from "./pairing.ts";
import { markHandled, nextOffset, pendingRows, type PendingRow, recordFailure, saveBatch } from "./store.ts";
import type { TgUpdate } from "./types.ts";

export interface PollOptions {
	api: Api;
	db: DatabaseSync;
	settingsPath: string;
	now: () => Date;
	log: AppLog;
	timeoutSeconds: number;
	allowedUpdates: readonly string[];
	retryMs: number;
	maxRetryMs: number;
	maxAttempts: number;
	handle: (row: PendingRow) => Promise<void>;
}

export interface Poller {
	pause(): void;
	resume(): void;
	/** Stops asking for updates and waits for the cycle in flight to end. A poll that is waiting is cancelled. */
	stop(): Promise<void>;
}

export function startPoller(options: PollOptions): Poller {
	let paused = false;
	let stopping = false;
	let abort = new AbortController();
	let wake: (() => void) | undefined;

	const sleep = (ms: number): Promise<void> =>
		new Promise((resolve) => {
			const finish = () => {
				clearTimeout(timer);
				wake = undefined;
				resolve();
			};
			const timer = setTimeout(finish, ms);
			wake = finish;
		});

	const at = (): string => options.now().toISOString();

	const saveUpdates = (updates: TgUpdate[], offset: number | undefined): void => {
		if (updates.length === 0) return;
		const settings = readSettings(options.settingsPath);
		const now = options.now();
		const decisions = updates.map((update) => decide(update, settings, now));
		const next = Math.max(offset ?? 0, ...updates.map((update) => update.update_id + 1));
		saveBatch(options.db, decisions.map((decision) => decision.row), next, now.toISOString());
		for (const decision of decisions) if (decision.attempt) countAttempt(options.settingsPath, now);
	};

	const handleOne = async (row: PendingRow): Promise<void> => {
		try {
			await options.handle(row);
		} catch (error) {
			if (recordFailure(options.db, row.updateId, options.maxAttempts, at()) === "gave_up") {
				options.log.write({ level: "error", component: "telegram", code: "telegram.gave_up" });
			}
			throw error;
		}
		markHandled(options.db, row.updateId, at());
	};

	const cycle = async (): Promise<void> => {
		const offset = nextOffset(options.db);
		abort = new AbortController();
		const updates = await options.api.getUpdates(offset, options.timeoutSeconds, options.allowedUpdates, abort.signal);
		// A pause or a stop that lands while the poll waits holds: what came back is not saved, so Telegram sends it again.
		if (stopping || paused) return;
		saveUpdates(updates, offset);
		for (const row of pendingRows(options.db)) {
			if (stopping || paused) return;
			await handleOne(row);
		}
	};

	const backoff = (failures: number, error: unknown): number => {
		if (error instanceof TelegramError && error.retryAfter !== undefined) return error.retryAfter * 1000;
		return Math.min(options.maxRetryMs, options.retryMs * 2 ** (failures - 1));
	};

	const run = async (): Promise<void> => {
		let failures = 0;
		while (!stopping) {
			if (paused) {
				await sleep(options.retryMs);
				continue;
			}
			try {
				await cycle();
				failures = 0;
			} catch (error) {
				if (stopping) return;
				failures += 1;
				options.log.write({ level: "warn", component: "telegram", code: errorCode(error) });
				await sleep(backoff(failures, error));
			}
		}
	};

	const loop = run();
	return {
		pause() {
			paused = true;
		},
		resume() {
			paused = false;
			wake?.();
		},
		async stop() {
			stopping = true;
			abort.abort();
			wake?.();
			await loop;
		},
	};
}
