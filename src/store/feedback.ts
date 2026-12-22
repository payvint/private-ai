/**
 * Your feedback on replies (ticket 27, pulled forward). A feedback message is kept once, by its chat and message ID, with the task it
 * points to (when it points to one) and the message it replies to. The feedback report reads it with the task's messages and calls.
 */
import type { DatabaseSync } from "node:sqlite";
import { number, type Row, text } from "./rows.ts";

export interface FeedbackInput {
	chatId: number;
	messageId: number;
	/** The task the feedback points to. Undefined when it points to none. */
	taskId?: string | undefined;
	/** The message you replied to, when the feedback is a reply. */
	replyTo?: number | undefined;
	text: string;
	/** When you sent it, as an ISO string. */
	at: string;
}

export interface FeedbackRow extends FeedbackInput {
	id: number;
}

/** Keeps one feedback message. Returns false, and keeps nothing new, when this message was kept already. */
export function recordFeedback(db: DatabaseSync, entry: FeedbackInput): boolean {
	const result = db
		.prepare("INSERT OR IGNORE INTO feedback (task_id, chat_id, message_id, reply_to, text, at) VALUES (?, ?, ?, ?, ?, ?)")
		.run(entry.taskId ?? null, entry.chatId, entry.messageId, entry.replyTo ?? null, entry.text, entry.at);
	return Number(result.changes) > 0;
}

/**
 * The newest task of a chat that has a reply in it (the bot's message sent for it), other than `except`. Ordered by when the reply
 * was sent, and then by the order it was stored. Undefined when there is none.
 */
export function lastRepliedTask(db: DatabaseSync, chatId: number, except?: string): string | undefined {
	const row = db
		.prepare(
			"SELECT task_id FROM task_messages WHERE chat_id = ? AND role = 'reply' AND (? IS NULL OR task_id <> ?) ORDER BY at DESC, rowid DESC LIMIT 1",
		)
		.get(chatId, except ?? null, except ?? null) as Row | undefined;
	return row === undefined ? undefined : text(row, "task_id");
}

/** The feedback sent at or after `since` (an ISO string; "" for all of it), oldest first. */
export function feedbackEntries(db: DatabaseSync, since: string): FeedbackRow[] {
	return db
		.prepare("SELECT id, task_id, chat_id, message_id, reply_to, text, at FROM feedback WHERE at >= ? ORDER BY at, id")
		.all(since)
		.map((row) => ({
			id: number(row, "id"),
			taskId: row.task_id === null ? undefined : text(row, "task_id"),
			chatId: number(row, "chat_id"),
			messageId: number(row, "message_id"),
			replyTo: row.reply_to === null ? undefined : number(row, "reply_to"),
			text: text(row, "text"),
			at: text(row, "at"),
		}));
}
