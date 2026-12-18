/**
 * Keeps the bot's texts in the chat history (ticket 49). The Telegram calls the routes make (pairing, answers, questions and
 * comment prompts) go through this wrapper, so each text sent is kept once, after Telegram accepts it.
 */
import type { DatabaseSync } from "node:sqlite";
import { recordHistory } from "../../store/history.ts";
import type { Api } from "./api.ts";

/** The same API, where each text it sends is also kept in the chat history. */
export function keepingHistory(api: Api, db: DatabaseSync, now: () => Date): Api {
	return {
		...api,
		sendMessage: async (chatId, text, options) => {
			const sent = await api.sendMessage(chatId, text, options);
			recordHistory(db, { chatId, messageId: sent, fromYou: false, text, at: now().toISOString() });
			return sent;
		},
	};
}
