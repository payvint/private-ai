/**
 * The trend plan (ticket 40): compute the weight trend in code, then reply with it. The model only phrases the reply.
 */
import type { Plan } from "../../core/plan.ts";

export const trendPlan: Plan = {
	goal: "Show the weight trend, from the facts code computes.",
	inputLabels: { chatId: "public", messageId: "public", text: "private", bound: "public", sentAt: "public" },
	steps: [
		{ id: "compute", where: "mac", op: "trend.compute", inputs: {} },
		{
			id: "reply",
			where: "mac",
			op: "trend.reply",
			inputs: { facts: "compute.facts", count: "compute.count", average: "compute.average", list: "compute.list" },
		},
	],
};
