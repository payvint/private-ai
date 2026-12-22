/**
 * The food plan (ticket 16, round 2a): reads a message about what you ate or drank, finds each food in the food list, checks each
 * action, writes the checked ones, and replies. When the check is not sure, or a food is not in the list, the reply asks you a
 * question with two buttons, and the answer step acts on your answer. It is named food@1, and `/food` starts it.
 */
import type { Plan } from "../../core/plan.ts";

export const foodPlan: Plan = {
	goal: "Read a message about what you ate or drank: log, add, change or remove a meal, its foods found in the food list, and reply with what was logged.",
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
		{ id: "context", where: "mac", op: "food.context", inputs: { text: "input.text" } },
		{ id: "read", where: "mac", op: "food.read", inputs: { message: "input.text", needs: "context.needs" } },
		{ id: "check", where: "mac", op: "food.check", inputs: { reading: "read.reading", facts: "context.facts" } },
		{ id: "match", where: "mac", op: "food.match", inputs: { checked: "check.checked" } },
		{
			id: "act",
			where: "mac",
			op: "food.act",
			inputs: { checked: "check.checked", matches: "match.matches", noDatabase: "match.noDatabase", shown: "context.shown", facts: "context.facts" },
		},
		{
			id: "reply",
			where: "mac",
			op: "food.reply",
			inputs: { written: "act.written", question: "act.question", notFound: "act.notFound", allNotFound: "act.allNotFound", noDatabase: "act.noDatabase", checked: "check.checked" },
		},
		{ id: "answer", where: "mac", op: "food.answer", inputs: { asked: "reply.asked", ask: "reply.ask", pending: "act.pending" } },
	],
};
