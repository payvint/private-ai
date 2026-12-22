/**
 * The input a reading task starts with (ticket 43): the message, and what the binding rules decided. The router reads the message.
 */
import type { Bound } from "../binding/bound.ts";
import type { ReadingInput } from "./reading.ts";
import type { Message } from "../../workflows/core/deps.ts";

export function readingInput(message: Message, text: string, sentAt: string, bound: Bound): ReadingInput {
	return { chatId: message.chatId, messageId: message.messageId, text, bound, sentAt };
}
