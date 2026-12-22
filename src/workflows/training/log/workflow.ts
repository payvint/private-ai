/**
 * The training plan (ticket 17, round B): reads a message about a workout, checks each action, writes the checked ones, and replies.
 * When the check is not sure, or a number needs its unit, the reply asks one question with buttons, and the answer step acts on
 * your answer. It is named training@1, and `/train` starts it.
 */
import type { Plan } from "../../../core/plan.ts";

export const trainingPlan: Plan = {
	goal: "Read a message about a workout you did: log, change or remove a training, its exercises, sets, distances, times and heart rates, and reply with what was logged.",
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
		{ id: "context", where: "mac", op: "training.context", inputs: { text: "input.text" } },
		{ id: "read", where: "mac", op: "training.read", inputs: { message: "input.text", needs: "context.needs" } },
		{ id: "check", where: "mac", op: "training.check", inputs: { reading: "read.reading", facts: "context.facts" } },
		{ id: "act", where: "mac", op: "training.act", inputs: { checked: "check.checked", shown: "context.shown", facts: "context.facts" } },
		{ id: "evaluate", where: "mac", op: "training.evaluate", inputs: { written: "act.written", sentAt: "input.sentAt" } },
		{
			id: "reply",
			where: "mac",
			op: "training.reply",
			inputs: { written: "act.written", question: "act.question", extra: "act.extra", checked: "check.checked", evaluated: "evaluate.evaluated" },
		},
		{ id: "answer", where: "mac", op: "training.answer", inputs: { asked: "reply.asked", ask: "reply.ask", pending: "act.pending" } },
	],
};
