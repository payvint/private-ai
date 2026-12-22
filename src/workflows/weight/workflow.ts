/**
 * The weight reader plan (ticket 50): reads a message about your weight, checks each action, writes the checked ones, and replies. When
 * the check is not sure, the reply asks you a question with buttons, and the answer step acts on your answer (ticket 52).
 * It replaces the weight amendment (weight-amend@1). Its name and version are weight@2, so a reply to a weight of any version, and
 * `/weight`, start it.
 */
import type { Plan } from "../../core/plan.ts";

export const weightReaderPlan: Plan = {
	goal: "Read a message about your weight: log, change or remove a weight, checked by code, and reply with what was done.",
	inputLabels: {
		chatId: "public",
		messageId: "public",
		text: "private",
		message: "private",
		sentAt: "public",
		replyTo: "public",
		rule: "public",
		asked: "private",
	},
	steps: [
		{ id: "context", where: "mac", op: "weight.context", inputs: { text: "input.text" } },
		{ id: "read", where: "mac", op: "weight.read", inputs: { message: "input.text", needs: "context.needs" } },
		{ id: "check", where: "mac", op: "weight.check", inputs: { reading: "read.reading", facts: "context.facts" } },
		{ id: "act", where: "mac", op: "weight.act", inputs: { checked: "check.checked", shown: "context.shown" } },
		{ id: "reply", where: "mac", op: "weight.reader-reply", inputs: { checked: "check.checked", saved: "act.saved", shown: "context.shown" } },
		{ id: "answer", where: "mac", op: "weight.answer", inputs: { asked: "reply.asked", ask: "reply.ask", shown: "context.shown", facts: "context.facts" } },
	],
};
