/**
 * The chat history (ticket 49): what you wrote and what the bot wrote, kept so the router and the readers can read a message
 * with the conversation in view (ADR 35). It is private: it stays in the store and is never written to the public log. An entry
 * is written once; old entries are pruned when new ones come in.
 */
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../config.ts";
import { number, text } from "./rows.ts";

export interface HistoryEntry {
	chatId: number;
	messageId: number;
	/** true when you wrote it, false when the bot did. */
	fromYou: boolean;
	text: string;
	/** When it was sent, as an ISO string. */
	at: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Keeps one message. A message already kept is left as it is, so a write that runs twice keeps one row. Entries older than
 * `intake.history.keepDays` (counted from this message's time) are removed.
 */
export function recordHistory(db: DatabaseSync, entry: HistoryEntry): void {
	db.prepare(
		"INSERT INTO chat_history (chat_id, message_id, from_you, text, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
	).run(entry.chatId, entry.messageId, entry.fromYou ? 1 : 0, entry.text, entry.at);
	const cutoff = new Date(Date.parse(entry.at) - CONFIG.intake.history.keepDays * 24 * HOUR).toISOString();
	db.prepare("DELETE FROM chat_history WHERE at < ?").run(cutoff);
}

export interface HistoryQuery {
	/** Only messages with a smaller message ID than this one (the message being read). */
	before?: number;
	/** How many entries at most. */
	limit?: number;
	/** Only messages sent within this many hours of `now`. */
	sinceHours?: number;
	now: Date;
}

/**
 * The newest entries of a chat that match the query, oldest first. The defaults come from `intake.history`: its message count and
 * its hours.
 */
export function recentHistory(db: DatabaseSync, chatId: number, query: HistoryQuery): HistoryEntry[] {
	const limit = query.limit ?? CONFIG.intake.history.messages;
	const hours = query.sinceHours ?? CONFIG.intake.history.hours;
	const since = new Date(query.now.getTime() - hours * HOUR).toISOString();
	const rows = db
		.prepare(
			"SELECT chat_id, message_id, from_you, text, at FROM chat_history WHERE chat_id = ? AND at >= ? AND (? IS NULL OR message_id < ?) ORDER BY at DESC, rowid DESC LIMIT ?",
		)
		.all(chatId, since, query.before ?? null, query.before ?? null, limit);
	return rows
		.map((row) => ({
			chatId: number(row, "chat_id"),
			messageId: number(row, "message_id"),
			fromYou: number(row, "from_you") === 1,
			text: text(row, "text"),
			at: text(row, "at"),
		}))
		.reverse();
}

/** How long ago a message was sent, in words: "just now", "3 min ago" or "2 h ago". A time in the future counts as now. */
export function ageText(ms: number): string {
	if (ms < MINUTE) return "just now";
	if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min ago`;
	return `${Math.floor(ms / HOUR)} h ago`;
}

/** One line per entry, such as `the person, 3 min ago: no 72` and `the assistant, 3 min ago: Got it: 70.2 kg today`. Pure: it reads no clock. */
export function historyLines(entries: readonly HistoryEntry[], now: Date): string[] {
	return entries.map((entry) => {
		const who = entry.fromYou ? "the person" : "the assistant";
		return `${who}, ${ageText(now.getTime() - Date.parse(entry.at))}: ${entry.text}`;
	});
}
