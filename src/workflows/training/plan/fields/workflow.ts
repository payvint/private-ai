/**
 * The fields plan (ticket 19): `/profile fields` shows the fields Claude may see and asks Approve, Change or Comment; a change asks each
 * field in turn; a comment is read by the local model. Every step runs on the Mac, since the words are yours. It is named fields@1.
 */
import type { Plan } from "../../../../core/plan.ts";

export const fieldsPlan: Plan = {
	goal: "Set which fields of your training Claude may see: show them and ask, change them one by one, or read your comment on them. Code stores the setting in your profile.",
	inputLabels: {
		chatId: "public",
		messageId: "public",
		text: "private",
		message: "private",
		sentAt: "public",
		replyTo: "public",
		rule: "public",
	},
	steps: [
		{ id: "ask", where: "mac", op: "fields.ask", inputs: {} },
		{ id: "answer", where: "mac", op: "fields.answer", inputs: { asked: "ask.asked", pending: "ask.pending" } },
	],
};
