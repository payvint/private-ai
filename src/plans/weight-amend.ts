/**
 * The weight amendment plan (ticket 43): a follow-up to a weight changes it, or is read as a new message. The task is linked to the
 * follow-up as its origin, so its reply goes to the follow-up.
 */
import type { Plan } from "../core/plan.ts";

export const weightAmendPlan: Plan = {
	goal: "Change a weight a follow-up corrects, or remove it, and reply with the change.",
	inputLabels: { chatId: "public", messageId: "public", text: "private", sentAt: "public", amends: "public", rule: "public" },
	steps: [
		{ id: "find", where: "mac", op: "weight.find", inputs: { amends: "input.amends" } },
		{ id: "read", where: "mac", op: "weight.read-change", inputs: { text: "input.text", kg: "find.kg", rule: "input.rule" } },
		{
			id: "apply",
			where: "mac",
			op: "weight.apply",
			inputs: { rowTask: "find.rowTask", measuredAt: "find.measuredAt", change: "read.change", kg: "read.kg" },
		},
		{
			id: "reply",
			where: "mac",
			op: "weight.amend-reply",
			inputs: { change: "read.change", kg: "read.kg", measuredAt: "find.measuredAt", current: "find.kg" },
		},
	],
};
