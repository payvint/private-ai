import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Api } from "../../../src/channels/telegram/api.ts";
import { keepingHistory } from "../../../src/channels/telegram/history.ts";
import { recentHistory } from "../../../src/store/history.ts";
import { testDatabase } from "./fakes.ts";

const NOW = new Date("2026-12-14T10:00:00.000Z");

describe("the Telegram sends that are kept in the chat history", () => {
	let t: ReturnType<typeof testDatabase>;

	beforeEach(() => {
		t = testDatabase();
	});
	afterEach(() => t.remove());

	it("a text the bot sends is kept under the message ID Telegram gave it, and the call returns that ID", async () => {
		const sent: Array<{ chatId: number; text: string; replyTo?: number }> = [];
		const api = {
			sendMessage: async (chatId: number, text: string, options?: { replyTo?: number }) => {
				sent.push({ chatId, text, replyTo: options?.replyTo });
				return 900;
			},
		} as unknown as Api;
		const kept = keepingHistory(api, t.db, () => NOW);
		expect(await kept.sendMessage(1, "Paired. Replies will come to this chat.", { replyTo: 5 })).toBe(900);
		expect(sent).toEqual([{ chatId: 1, text: "Paired. Replies will come to this chat.", replyTo: 5 }]);
		expect(recentHistory(t.db, 1, { now: NOW })).toEqual([
			{ chatId: 1, messageId: 900, fromYou: false, text: "Paired. Replies will come to this chat.", at: NOW.toISOString() },
		]);
	});

	it("a send that Telegram refuses is not kept", async () => {
		const api = {
			sendMessage: async () => {
				throw new Error("refused");
			},
		} as unknown as Api;
		await expect(keepingHistory(api, t.db, () => NOW).sendMessage(1, "no")).rejects.toThrow("refused");
		expect(recentHistory(t.db, 1, { now: NOW })).toEqual([]);
	});
});
