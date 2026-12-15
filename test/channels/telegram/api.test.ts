import { describe, expect, it } from "vitest";
import { errorCode, TelegramError, telegramApi } from "../../../src/channels/telegram/api.ts";

/** A synthetic token, shaped like BotFather's. It must never appear in an error message. */
const TOKEN = "123456:SYNTHETIC_TOKEN_ABCDEFGHIJKLMNOP";
const HOST = "https://api.telegram.org";

interface Call {
	url: string;
	method: string | undefined;
	body: unknown;
}

/** A fetch that records each call and answers with `respond`. It yields once, as a real network call would. */
function fakeFetch(respond: (url: string) => Response | Promise<Response>): { fetch: typeof fetch; calls: Call[] } {
	const calls: Call[] = [];
	const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		const url = String(input);
		const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
		calls.push({ url, method: init?.method, body });
		await new Promise((resolve) => setTimeout(resolve, 1));
		return respond(url);
	};
	return { fetch: fetchFn as typeof fetch, calls };
}

const ok = (result: unknown): Response => new Response(JSON.stringify({ ok: true, result }), { status: 200 });
const fail = (body: unknown): Response => new Response(JSON.stringify(body), { status: 400 });

async function errorOf(work: () => Promise<unknown>): Promise<TelegramError> {
	try {
		await work();
	} catch (error) {
		if (error instanceof TelegramError) return error;
		throw error;
	}
	throw new Error("expected an error");
}

describe("the Telegram API client", () => {
	it("builds each URL from the https host and the token, and sends the getUpdates options", async () => {
		const { fetch, calls } = fakeFetch(() => ok([]));
		const api = telegramApi({ token: TOKEN, host: HOST, fetch });
		await api.getUpdates(5, 25, ["message", "callback_query"]);
		expect(calls[0]?.url).toBe(`${HOST}/bot${TOKEN}/getUpdates`);
		expect(calls[0]?.method).toBe("POST");
		expect(calls[0]?.body).toEqual({ offset: 5, timeout: 25, allowed_updates: ["message", "callback_query"] });
	});

	it("leaves the offset out before the first batch", async () => {
		const { fetch, calls } = fakeFetch(() => ok([]));
		await telegramApi({ token: TOKEN, host: HOST, fetch }).getUpdates(undefined, 0, []);
		expect(calls[0]?.body).not.toHaveProperty("offset");
	});

	it("keeps only the updates with an update ID", async () => {
		const { fetch } = fakeFetch(() => ok([{ update_id: 1 }, { nope: true }, 5, { update_id: 2 }]));
		const updates = await telegramApi({ token: TOKEN, host: HOST, fetch }).getUpdates(undefined, 0, []);
		expect(updates.map((update) => update.update_id)).toEqual([1, 2]);
	});

	it("refuses an update list that is not a list", async () => {
		const { fetch } = fakeFetch(() => ok({}));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).getUpdates(undefined, 0, []));
		expect(error.code).toBe("telegram.response");
	});

	it("refuses a host that is not https", () => {
		expect(() => telegramApi({ token: TOKEN, host: "http://api.example.test", fetch })).toThrow(TelegramError);
		try {
			telegramApi({ token: TOKEN, host: "http://api.example.test", fetch });
		} catch (error) {
			expect(errorCode(error)).toBe("telegram.host");
		}
	});

	it("maps an API error to its code and its retry time", async () => {
		const { fetch } = fakeFetch(() => fail({ ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 7 } }));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).getUpdates(undefined, 0, []));
		expect(error.code).toBe("telegram.api.429");
		expect(error.retryAfter).toBe(7);
	});

	it("reports an API error with no code as unknown", async () => {
		const { fetch } = fakeFetch(() => fail({ ok: false }));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).getUpdates(undefined, 0, []));
		expect(error.code).toBe("telegram.api.unknown");
		expect(error.retryAfter).toBeUndefined();
	});

	it("a fetch failure carries only its code, never the URL or the token", async () => {
		const fetchFn = (async (input: string | URL | Request) => {
			throw new Error(`connect failed for ${String(input)}`);
		}) as typeof fetch;
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch: fetchFn }).getUpdates(undefined, 0, []));
		expect(error.code).toBe("telegram.request");
		expect(error.message).toBe("telegram.request");
		expect(error.message).not.toContain(TOKEN);
	});

	it("an abort is reported as aborted", async () => {
		const fetchFn = (async () => {
			throw Object.assign(new Error("the operation was aborted"), { name: "AbortError" });
		}) as typeof fetch;
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch: fetchFn }).getUpdates(undefined, 0, []));
		expect(error.code).toBe("telegram.aborted");
	});

	it("a body that is not JSON is a response error", async () => {
		const { fetch } = fakeFetch(() => new Response("<html>not json</html>", { status: 200 }));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).getUpdates(undefined, 0, []));
		expect(error.code).toBe("telegram.response");
	});

	it("a JSON body that is not an object is a response error", async () => {
		const { fetch } = fakeFetch(() => new Response("[]", { status: 200 }));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).getUpdates(undefined, 0, []));
		expect(error.code).toBe("telegram.response");
	});

	it("sendMessage quotes the message it answers, sends the markup, and returns the new message ID", async () => {
		const { fetch, calls } = fakeFetch(() => ok({ message_id: 42 }));
		const id = await telegramApi({ token: TOKEN, host: HOST, fetch }).sendMessage(1, "hi", { replyTo: 9, markup: { force_reply: true } });
		expect(id).toBe(42);
		expect(calls[0]?.url).toBe(`${HOST}/bot${TOKEN}/sendMessage`);
		expect(calls[0]?.body).toEqual({ chat_id: 1, text: "hi", reply_parameters: { message_id: 9 }, reply_markup: { force_reply: true } });
	});

	it("sendMessage without a quote or markup sends neither", async () => {
		const { fetch, calls } = fakeFetch(() => ok({ message_id: 43 }));
		await telegramApi({ token: TOKEN, host: HOST, fetch }).sendMessage(1, "plain");
		expect(calls[0]?.body).toEqual({ chat_id: 1, text: "plain" });
	});

	it("sendMessage refuses an answer with no message ID", async () => {
		const { fetch } = fakeFetch(() => ok({}));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).sendMessage(1, "x"));
		expect(error.code).toBe("telegram.response");
	});

	it("answerCallback, clearButtons and setCommands send their fields", async () => {
		const { fetch, calls } = fakeFetch(() => ok(true));
		const api = telegramApi({ token: TOKEN, host: HOST, fetch });
		await api.answerCallback("cb1", "Noted.");
		await api.clearButtons(1, 54);
		await api.setCommands([{ command: "food", description: "Log a meal" }]);
		expect(calls.map((call) => call.url)).toEqual([
			`${HOST}/bot${TOKEN}/answerCallbackQuery`,
			`${HOST}/bot${TOKEN}/editMessageReplyMarkup`,
			`${HOST}/bot${TOKEN}/setMyCommands`,
		]);
		expect(calls[0]?.body).toEqual({ callback_query_id: "cb1", text: "Noted." });
		expect(calls[1]?.body).toEqual({ chat_id: 1, message_id: 54, reply_markup: { inline_keyboard: [] } });
		expect(calls[2]?.body).toEqual({ commands: [{ command: "food", description: "Log a meal" }] });
	});

	it("filePath returns the path and size; a missing path is a response error", async () => {
		const { fetch } = fakeFetch(() => ok({ file_path: "photos/a.jpg", file_size: 4 }));
		expect(await telegramApi({ token: TOKEN, host: HOST, fetch }).filePath("f1")).toEqual({ path: "photos/a.jpg", size: 4 });
		const none = fakeFetch(() => ok({ file_size: 4 }));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch: none.fetch }).filePath("f1"));
		expect(error.code).toBe("telegram.response");
	});

	it("filePath returns no size when Telegram gives none", async () => {
		const { fetch } = fakeFetch(() => ok({ file_path: "photos/a.jpg" }));
		expect(await telegramApi({ token: TOKEN, host: HOST, fetch }).filePath("f1")).toEqual({ path: "photos/a.jpg", size: undefined });
	});

	it("download returns the bytes from the file URL", async () => {
		const { fetch, calls } = fakeFetch(() => new Response(new Uint8Array([1, 2, 3])));
		const bytes = await telegramApi({ token: TOKEN, host: HOST, fetch }).download("photos/a.jpg", 10);
		expect(Array.from(bytes)).toEqual([1, 2, 3]);
		expect(calls[0]?.url).toBe(`${HOST}/file/bot${TOKEN}/photos/a.jpg`);
	});

	it("download refuses a file over the limit", async () => {
		const { fetch } = fakeFetch(() => new Response(new Uint8Array([1, 2, 3])));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).download("photos/a.jpg", 2));
		expect(error.code).toBe("telegram.file_too_big");
	});

	it("download reports an HTTP error by its status", async () => {
		const { fetch } = fakeFetch(() => new Response("gone", { status: 404 }));
		const error = await errorOf(() => telegramApi({ token: TOKEN, host: HOST, fetch }).download("photos/a.jpg", 10));
		expect(error.code).toBe("telegram.file.404");
	});

	it("errorCode gives a fixed word for any error that is not ours", () => {
		expect(errorCode(new Error("anything at all"))).toBe("telegram.failed");
		expect(errorCode(new TelegramError("telegram.request"))).toBe("telegram.request");
	});
});
