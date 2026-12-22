/**
 * The ops of the weight trend, trend@2 (ticket 40): the trend computed in code, then written as a reply. The model only phrases the
 * reply; code's list of weights goes after it.
 */
import { CONFIG } from "../../config.ts";
import type { Label, Op } from "../../core/ops.ts";
import type { Message, WorkflowDeps } from "../core/deps.ts";
import { replyFor } from "../core/reply.ts";
import { trendFacts, trendOf, weightLines } from "./trend.ts";
import { weightsSince } from "../../store/weights.ts";
import { messageOf, op, sentAtOf } from "./v1-ops.ts";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The trend facts, computed in code: the lines a reply may use, the count of weights, and the average (or "none"). */
export function trendCompute(deps: WorkflowDeps): Op {
	const labels: Record<string, Label> = { facts: "private", count: "private", average: "private", list: "private" };
	return op({
		name: "trend.compute",
		label: "working out your trend",
		where: "mac",
		inputs: {},
		outputs: labels,
		run: async (context) => {
			const days = CONFIG.weight.trendDays;
			const since = new Date(Date.parse(sentAtOf(context.input, deps)) - days * MS_PER_DAY).toISOString();
			const points = weightsSince(deps.db, since);
			const trend = trendOf(points, since);
			return {
				facts: trendFacts(trend, days),
				count: trend.count,
				average: trend.average === undefined ? "none" : String(trend.average),
				list: weightLines(points, days, deps.zone),
			};
		},
	});
}

/** Writes the trend reply from the facts, says it, marks the message, and summarizes the trend. */
export function trendReply(deps: WorkflowDeps): Op {
	return op({
		name: "trend.reply",
		label: "writing your trend reply",
		where: "mac",
		inputs: { facts: "private", count: "private", average: "private", list: "private" },
		outputs: {},
		effects: ["reply", "react", "summarize"],
		run: async (context, inputs) => {
			const input = context.input as Message & { text: string };
			const message = messageOf(input);
			const facts = inputs.facts as string[];
			const text = await replyFor(deps, {
				task: context.task,
				workflow: "trend",
				chatId: message.chatId,
				messageId: message.messageId,
				facts,
				brief: input.text,
			});
			// The list is code's own text, so it goes after the model's reply and is not part of the number check.
			const lines = inputs.list as string[] | undefined;
			const shown = lines === undefined || lines.length === 0 ? text : `${text}\n\n${lines.join("\n")}`;
			await context.effects.reply(message, shown);
			await context.effects.react(message, CONFIG.telegram.reactions.success);
			const body = [
				`Weights in the last ${CONFIG.weight.trendDays} days: ${String(inputs.count)}.`,
				`Average: ${String(inputs.average)}.`,
				`Reply: ${text}`,
			].join("\n");
			context.effects.summarize(body);
			return {};
		},
	});
}
