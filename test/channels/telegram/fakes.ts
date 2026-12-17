import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Api, Command, FileInfo } from "../../../src/channels/telegram/api.ts";
import type { TgMessage, TgUpdate } from "../../../src/channels/telegram/types.ts";
import type { AnswerResult, Kind, LiveTask, Runtime, TaskRef } from "../../../src/core/runtime/types.ts";
import type { AppEvent, AppLog } from "../../../src/log/app-log.ts";
import { openDatabase } from "../../../src/store/database.ts";
import { scratchFolder } from "../../helpers.ts";

/** How long the fake waits for an update when none is queued: a stand-in for Telegram's long poll. */
const WAIT_MS = 2;

export interface Sent {
	id: number;
	chatId: number;
	text: string;
	replyTo: number | undefined;
	markup: unknown;
}

/**
 * A fake Telegram. Like the real one, it keeps an update until a call asks for an offset above its ID: that call confirms
 * it. It records every message sent, so a test can read what was said and to whom.
 */
export class FakeTelegram implements Api {
	queue: TgUpdate[] = [];
	asked: (number | undefined)[] = [];
	sent: Sent[] = [];
	callbacks: { id: string; text: string | undefined }[] = [];
	cleared: { chatId: number; messageId: number }[] = [];
	reactions: { chatId: number; messageId: number; emoji: string }[] = [];
	commands: Command[] = [];
	files = new Map<string, FileInfo>();
	downloads = new Map<string, Uint8Array>();
	/** Errors thrown by the next calls to getUpdates or sendMessage, in order. */
	failures: Error[] = [];
	private nextId = 100;

	push(...updates: TgUpdate[]): void {
		this.queue.push(...updates);
	}

	private failNext(): void {
		const error = this.failures.shift();
		if (error !== undefined) throw error;
	}

	async getUpdates(offset: number | undefined, _timeout: number, _allowed: readonly string[], signal?: AbortSignal): Promise<TgUpdate[]> {
		this.asked.push(offset);
		this.failNext();
		this.queue = this.queue.filter((update) => offset === undefined || update.update_id >= offset);
		if (this.queue.length > 0) return [...this.queue];
		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(resolve, WAIT_MS);
			signal?.addEventListener(
				"abort",
				() => {
					clearTimeout(timer);
					reject(new Error("aborted"));
				},
				{ once: true },
			);
		});
		return [];
	}

	async sendMessage(chatId: number, text: string, options: { replyTo?: number; markup?: unknown } = {}): Promise<number> {
		this.failNext();
		const id = this.nextId++;
		this.sent.push({ id, chatId, text, replyTo: options.replyTo, markup: options.markup });
		return id;
	}

	async answerCallback(callbackId: string, text?: string): Promise<void> {
		this.callbacks.push({ id: callbackId, text });
	}

	async clearButtons(chatId: number, messageId: number): Promise<void> {
		this.cleared.push({ chatId, messageId });
	}

	async setReaction(chatId: number, messageId: number, emoji: string): Promise<void> {
		this.reactions.push({ chatId, messageId, emoji });
	}

	async setCommands(commands: readonly Command[]): Promise<void> {
		this.commands = [...commands];
	}

	async filePath(fileId: string): Promise<FileInfo> {
		const file = this.files.get(fileId);
		if (file === undefined) throw new Error("no such file");
		return file;
	}

	async download(path: string): Promise<Uint8Array> {
		const bytes = this.downloads.get(path);
		if (bytes === undefined) throw new Error("no such download");
		return bytes;
	}
}

/** When the fake messages were sent: 2026-12-15T08:00:00Z, in seconds. */
export const SENT_UNIX = Date.UTC(2026, 11, 15, 8, 0, 0) / 1000;

export function textUpdate(updateId: number, chatId: number, text: string, extra: Partial<TgMessage> = {}): TgUpdate {
	return { update_id: updateId, message: { message_id: updateId, chat: { id: chatId }, date: SENT_UNIX, text, ...extra } };
}

export function callbackUpdate(updateId: number, chatId: number, data: string): TgUpdate {
	return {
		update_id: updateId,
		callback_query: { id: `cb${updateId}`, data, message: { message_id: 50 + updateId, chat: { id: chatId } } },
	};
}

export function photoUpdate(updateId: number, chatId: number, fileId: string): TgUpdate {
	return { update_id: updateId, message: { message_id: updateId, chat: { id: chatId }, date: SENT_UNIX, photo: [{ file_id: fileId, file_size: 4 }] } };
}

export interface FakeRuntime {
	runtime: Runtime;
	answers: { task: TaskRef; question: number; text: string }[];
}

/** A runtime whose only working call is `answer`, which records the answer and returns `result`. */
export function fakeRuntime(result: AnswerResult = "delivered"): FakeRuntime {
	const answers: { task: TaskRef; question: number; text: string }[] = [];
	const runtime: Runtime = {
		async start(_kind: Kind, _input: unknown, _parent?: TaskRef): Promise<TaskRef> {
			return 1;
		},
		async stop() {
			return "unknown";
		},
		async answer(task: TaskRef, question: number, text: string): Promise<AnswerResult> {
			answers.push({ task, question, text });
			return result;
		},
		async live(): Promise<LiveTask[]> {
			return [];
		},
		async close() {},
	};
	return { runtime, answers };
}

export function fakeLog(): AppLog & { events: AppEvent[] } {
	const events: AppEvent[] = [];
	return {
		events,
		write(event: AppEvent) {
			events.push(event);
		},
	};
}

/** A database and a folder of its own. `remove` closes the database and deletes the folder. */
export function testDatabase(): { db: DatabaseSync; folder: string; remove: () => void } {
	const scratch = scratchFolder("tg-test-");
	const db = openDatabase(join(scratch.path, "test.db"));
	return {
		db,
		folder: scratch.path,
		remove: () => {
			db.close();
			scratch.remove();
		},
	};
}

/** Waits until the condition holds, checking every few milliseconds, and fails after `ms`. */
export async function waitFor(condition: () => boolean, ms = 2000): Promise<void> {
	const end = Date.now() + ms;
	while (!condition()) {
		if (Date.now() > end) throw new Error("timed out waiting for the condition");
		await new Promise((resolve) => setTimeout(resolve, 2));
	}
}
