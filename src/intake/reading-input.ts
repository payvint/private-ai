/**
 * The input a reading task starts with (ticket 43): the message, and what the binding rules decided. The router reads the message.
 */
import type { Bound } from "../workflows/bound.ts";
import type { ReadingInput } from "../workflows/reading.ts";
import type { Message } from "../workflows/deps.ts";

export function readingInput(message: Message, text: string, sentAt: string, bound: Bound): ReadingInput {
	return { chatId: message.chatId, messageId: message.messageId, text, bound, sentAt };
}
