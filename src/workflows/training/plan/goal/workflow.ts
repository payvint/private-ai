/**
 * The goal plan (ticket 18): reads `/profile goal` into a race, a time and a day, checks each value in code, stores a sure goal as your
 * profile, and replies. An unsure goal, or a time with two readings, asks you first. `/profile` shows your goal. It is named goal@1.
 */
import type { Plan } from "../../../../core/plan.ts";

export const goalPlan: Plan = {
	goal: "Read a message from /profile: set your goal (a race, its time and its day), or show it. Code checks the reading, stores the goal in your profile, and replies.",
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
		{ id: "read", where: "mac", op: "goal.read", inputs: { text: "input.text", message: "input.message" } },
		{ id: "check", where: "mac", op: "goal.check", inputs: { reading: "read.reading", text: "input.text", sentAt: "input.sentAt" } },
		{ id: "act", where: "mac", op: "goal.act", inputs: { checked: "check.checked" } },
		{ id: "reply", where: "mac", op: "goal.reply", inputs: { checked: "check.checked", written: "act.written", question: "act.question" } },
		{ id: "answer", where: "mac", op: "goal.answer", inputs: { asked: "reply.asked", ask: "reply.ask", pending: "act.pending" } },
	],
};
