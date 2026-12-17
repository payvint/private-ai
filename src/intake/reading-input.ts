/**
 * The input a reading task starts with (ticket 43): the message, code's draft of its weights, and what the binding rules decided. The
 * intake and the weight amendment both start a reading this way.
 */
import type { Bound } from "../workflows/bound.ts";
import type { ReadingInput } from "../workflows/reading.ts";
import type { Message } from "../workflows/deps.ts";
import { draftOf } from "./draft.ts";

export function readingInput(message: Message, text: string, sentAt: string, bound: Bound): ReadingInput {
	return { chatId: message.chatId, messageId: message.messageId, text, drafts: draftOf(text), bound, sentAt };
}
