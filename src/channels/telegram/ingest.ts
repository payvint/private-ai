/**
 * Decides what to save for each update, before anything is handled. A paired chat's update is saved to be handled. A pairing
 * code from a chat that is not paired yet is saved as a pairing row. Every other update is saved with no body, already
 * handled, so its ID still moves the offset and nothing of a stranger's is kept.
 */
import { codeMatches, livePairing, pairedChat } from "./pairing.ts";
import type { Pairing } from "../../store/pairing.ts";
import type { NewRow } from "./store.ts";
import type { TgUpdate } from "./types.ts";

export type Body = { kind: "update"; update: TgUpdate } | { kind: "pair"; chatId: number; messageId: number };

export interface Decision {
	row: NewRow;
	/** True when a chat that is not paired sent something while a code is open: it counts as a wrong try. */
	attempt: boolean;
}

interface Incoming {
	chatId: number;
	messageId: number;
	text: string | undefined;
}

function incomingOf(update: TgUpdate): Incoming | undefined {
	const source = update.message ?? update.callback_query?.message;
	if (source === undefined) return undefined;
	return { chatId: source.chat.id, messageId: source.message_id, text: update.message?.text };
}

function ignored(updateId: number, attempt: boolean): Decision {
	return { row: { updateId, body: "", handled: true }, attempt };
}

export function decide(update: TgUpdate, pairing: Pairing, now: Date): Decision {
	const incoming = incomingOf(update);
	if (incoming === undefined) return ignored(update.update_id, false);
	const paired = pairedChat(pairing);
	if (paired === incoming.chatId) {
		return { row: { updateId: update.update_id, body: JSON.stringify({ kind: "update", update } satisfies Body), handled: false }, attempt: false };
	}
	if (paired !== undefined) return ignored(update.update_id, false);
	const pending = livePairing(pairing, now);
	if (pending === undefined) return ignored(update.update_id, false);
	if (incoming.text !== undefined && codeMatches(pending, incoming.text)) {
		const body: Body = { kind: "pair", chatId: incoming.chatId, messageId: incoming.messageId };
		return { row: { updateId: update.update_id, body: JSON.stringify(body), handled: false }, attempt: false };
	}
	return ignored(update.update_id, true);
}
