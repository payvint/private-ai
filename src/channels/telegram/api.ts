/**
 * The Telegram Bot API over an injected fetch (ticket 11). Every error is a TelegramError whose message is its code only,
 * such as telegram.api.429 or telegram.request. The token sits in each request URL, so no error text leaves this file.
 */
import { isRecord } from "./guards.ts";
import type { TgUpdate } from "./types.ts";

export class TelegramError extends Error {
	readonly code: string;
	readonly retryAfter: number | undefined;

	constructor(code: string, retryAfter?: number) {
		super(code);
		this.name = "TelegramError";
		this.code = code;
		this.retryAfter = retryAfter;
	}
}

/** The code of any error the channel caught: a TelegramError's code, or one fixed word for anything else. */
export function errorCode(error: unknown): string {
	return error instanceof TelegramError ? error.code : "telegram.failed";
}

export interface Command {
	command: string;
	description: string;
}

export interface FileInfo {
	path: string;
	size: number | undefined;
}

/** The calls the channel makes. Tests use a fake of this; production uses telegramApi. */
export interface Api {
	getUpdates(offset: number | undefined, timeoutSeconds: number, allowed: readonly string[], signal?: AbortSignal): Promise<TgUpdate[]>;
	sendMessage(chatId: number, text: string, options?: { replyTo?: number; markup?: unknown }): Promise<number>;
	answerCallback(callbackId: string, text?: string): Promise<void>;
	clearButtons(chatId: number, messageId: number): Promise<void>;
	setReaction(chatId: number, messageId: number, emoji: string): Promise<void>;
	setCommands(commands: readonly Command[]): Promise<void>;
	filePath(fileId: string): Promise<FileInfo>;
	download(path: string, maxBytes: number): Promise<Uint8Array>;
}

export interface ApiConfig {
	token: string;
	host: string;
	fetch: typeof fetch;
}

export function telegramApi(config: ApiConfig): Api {
	if (!config.host.startsWith("https://")) throw new TelegramError("telegram.host");
	const call = async (name: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> => {
		const response = await send(`${config.host}/bot${config.token}/${name}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			signal,
		});
		return unwrap(response);
	};
	const send = async (url: string, init: RequestInit): Promise<Response> => {
		try {
			return await config.fetch(url, init);
		} catch (error) {
			throw new TelegramError(isAbort(error) ? "telegram.aborted" : "telegram.request");
		}
	};
	return {
		async getUpdates(offset, timeoutSeconds, allowed, signal) {
			const result = await call("getUpdates", { offset, timeout: timeoutSeconds, allowed_updates: allowed }, signal);
			if (!Array.isArray(result)) throw new TelegramError("telegram.response");
			return result.filter(isUpdate);
		},
		async sendMessage(chatId, text, options = {}) {
			const body: Record<string, unknown> = { chat_id: chatId, text };
			if (options.replyTo !== undefined) body.reply_parameters = { message_id: options.replyTo };
			if (options.markup !== undefined) body.reply_markup = options.markup;
			const result = await call("sendMessage", body);
			if (!isRecord(result) || typeof result.message_id !== "number") throw new TelegramError("telegram.response");
			return result.message_id;
		},
		async answerCallback(callbackId, text) {
			await call("answerCallbackQuery", { callback_query_id: callbackId, text });
		},
		async clearButtons(chatId, messageId) {
			await call("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
		},
		async setReaction(chatId, messageId, emoji) {
			await call("setMessageReaction", { chat_id: chatId, message_id: messageId, reaction: [{ type: "emoji", emoji }] });
		},
		async setCommands(commands) {
			await call("setMyCommands", { commands });
		},
		async filePath(fileId) {
			const result = await call("getFile", { file_id: fileId });
			if (!isRecord(result) || typeof result.file_path !== "string") throw new TelegramError("telegram.response");
			return { path: result.file_path, size: typeof result.file_size === "number" ? result.file_size : undefined };
		},
		async download(path, maxBytes) {
			const response = await send(`${config.host}/file/bot${config.token}/${path}`, {});
			if (!response.ok) throw new TelegramError(`telegram.file.${response.status}`);
			const bytes = new Uint8Array(await response.arrayBuffer());
			if (bytes.byteLength > maxBytes) throw new TelegramError("telegram.file_too_big");
			return bytes;
		},
	};
}

async function unwrap(response: Response): Promise<unknown> {
	let body: unknown;
	try {
		body = await response.json();
	} catch {
		throw new TelegramError("telegram.response");
	}
	if (!isRecord(body)) throw new TelegramError("telegram.response");
	if (body.ok === true) return body.result;
	const code = typeof body.error_code === "number" ? String(body.error_code) : "unknown";
	const retry = isRecord(body.parameters) && typeof body.parameters.retry_after === "number" ? body.parameters.retry_after : undefined;
	throw new TelegramError(`telegram.api.${code}`, retry);
}

function isAbort(error: unknown): boolean {
	return isRecord(error) && error.name === "AbortError";
}

function isUpdate(value: unknown): value is TgUpdate {
	return isRecord(value) && typeof value.update_id === "number";
}
