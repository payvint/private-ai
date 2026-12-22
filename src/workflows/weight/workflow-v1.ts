/**
 * The weight plan (ticket 40): store the body weight, then say it. The reading starts it with the weight it found, and it replies on
 * its own.
 */
import type { Plan } from "../../core/plan.ts";

export const weightPlan: Plan = {
	goal: "Store a body weight and reply with it.",
	inputLabels: { chatId: "public", messageId: "public", value: "private", unit: "private", bound: "public", sentAt: "public" },
	steps: [
		{ id: "store", where: "mac", op: "weight.store", inputs: { value: "input.value", unit: "input.unit" } },
		{ id: "reply", where: "mac", op: "weight.reply", inputs: { kg: "store.kg" } },
	],
};
