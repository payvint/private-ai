/**
 * The weight workflow, as the workflow list sees it: the weight reader (weight@2), the first weight plan (weight@1), and the weight
 * trend (trend@2). `/weight` and the router's weight parts start the reader, `/trend` and a weight trend question start the trend, and
 * a reply to a weight starts the reader again, as its amendment (tickets 40, 43 and 50).
 */
import type { Kind } from "../../core/runtime/types.ts";
import { wordsOf } from "../../intake/router/check.ts";
import type { ReadingInput } from "../../intake/router/reading.ts";
import type { Part } from "../../intake/router/schema.ts";
import type { Inbound } from "../../intake/take.ts";
import type { PartStart, Start, WorkflowModule } from "../core/module.ts";
import { isWeightTrendAsk } from "./draft.ts";
import { type ReaderInput, weightReaderOps } from "./reader.ts";
import type { TrendInput } from "./trend.ts";
import { trendCompute, trendReply } from "./trend-ops.ts";
import { trendPlan } from "./trend-workflow.ts";
import { weightReply, weightStore } from "./v1-ops.ts";
import { weightPlan } from "./workflow-v1.ts";
import { weightReaderPlan } from "./workflow.ts";

/**
 * The retired amendment (ticket 43, replaced by weight@2 in ticket 50). A task of it stored before the change would be resumed by name,
 * so the kind stays registered: it ends at once, and nothing is written.
 */
const RETIRED_AMEND: Kind = { name: "weight-amend", version: 1, first: "end", phases: { end: async () => ({ move: "finish", result: "retired" }) } };

/** `/weight`, a command, starts the weight reader directly, with the words after the command as its message (ticket 50). */
function weight(message: Inbound, text: string): Start {
	const words = text.replace(/^\s*\/weight\b/iu, "").trim();
	const input: ReaderInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command" };
	return { kind: "weight@2", input };
}

/** `/trend`, a command, starts the trend workflow directly: the command already says what you want. */
function trend(message: Inbound, text: string): Start {
	const input: TrendInput = { chatId: message.chatId, messageId: message.messageId, text, bound: { rule: "command", command: "trend" }, sentAt: message.sentAt };
	return { kind: "trend@2", input };
}

/**
 * A weight reader's input: the words of its part (or the whole message), and the whole message. A comment on the router's question
 * goes with the words: it is yours, and it may say what the number is.
 */
function weightInput(start: PartStart): ReaderInput {
	const { input, now, comment, part } = start;
	const words = wordsOf(input.text, part.text);
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: comment === undefined ? words : `${words}\n${comment}`,
		message: input.text,
		sentAt: input.sentAt ?? now().toISOString(),
		rule: "read",
	};
}

/** A trend question's input: its own words, with the message's bound. */
function trendInput(input: ReadingInput, part: Part): TrendInput {
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: part.text,
		...(input.bound === undefined ? {} : { bound: input.bound }),
		...(input.sentAt === undefined ? {} : { sentAt: input.sentAt }),
	} as TrendInput;
}

export const weightWorkflow: WorkflowModule = {
	plans: [
		{ name: "trend", version: 2, plan: trendPlan },
		{ name: "weight", version: 1, plan: weightPlan },
		{ name: "weight", version: 2, plan: weightReaderPlan },
	],
	ops: ({ deps, kindOf }) => [
		weightStore(deps),
		weightReply(deps),
		trendCompute(deps),
		trendReply(deps),
		...weightReaderOps(
			deps,
			() => kindOf("reading@1"),
			() => kindOf("weight@2"),
		),
	],
	commands: { weight, trend },
	parts: {
		weight: (start) => ({ kind: "weight@2", input: weightInput(start) }),
		"question or request": (start) => (isWeightTrendAsk(start.part.text) ? { kind: "trend@2", input: trendInput(start.input, start.part) } : undefined),
	},
	amends: { "weight@1": "weight@2", "weight@2": "weight@2", "weight-amend@1": "weight@2" },
	retired: [RETIRED_AMEND],
};
