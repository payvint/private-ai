/**
 * The food workflow, as the workflow list sees it: the food plan (food@1). `/food` and the router's food parts start it, and a reply
 * to a meal starts it again, as its amendment (ticket 16).
 */
import { wordsOf } from "../../intake/router/check.ts";
import type { Inbound } from "../../intake/take.ts";
import type { PartStart, Start, WorkflowModule } from "../core/module.ts";
import { answerOp } from "./answer.ts";
import { matchOp } from "./match.ts";
import { type FoodInput, foodReaderOps } from "./reader.ts";
import { replyOp } from "./reply.ts";
import { foodPlan } from "./workflow.ts";
import { actOp } from "./writes.ts";

/** `/food`, a command, starts the food plan directly, with the words after the command as its message (ticket 16). */
function food(message: Inbound, text: string): Start {
	const words = text.replace(/^\s*\/food\b/iu, "").trim();
	const input: FoodInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command", ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }) };
	return { kind: "food@1", input };
}

/**
 * A food part's input: the words of the part (or the whole message), and the whole message. A comment on the router's question goes
 * with the words, as it does for a weight (ticket 16, round 2b).
 */
function foodInput(start: PartStart): FoodInput {
	const { input, now, comment, part } = start;
	const words = wordsOf(input.text, part.text);
	return {
		chatId: input.chatId,
		messageId: input.messageId,
		text: comment === undefined ? words : `${words}\n${comment}`,
		message: input.text,
		sentAt: input.sentAt ?? now().toISOString(),
		rule: comment === undefined ? "read" : "comment",
	};
}

export const foodWorkflow: WorkflowModule = {
	plans: [{ name: "food", version: 1, plan: foodPlan }],
	ops: ({ deps, kindOf }) => [
		...foodReaderOps(deps),
		matchOp(deps),
		actOp(deps),
		replyOp(deps, () => kindOf("reading@1")),
		answerOp(deps, () => kindOf("food@1")),
	],
	commands: { food },
	parts: { food: (start) => ({ kind: "food@1", input: foodInput(start) }) },
	amends: { "food@1": "food@1" },
};
