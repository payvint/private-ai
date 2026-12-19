/**
 * The answer step of the food reader (ticket 16, round 2a): when the reply asked a question, your answer is acted on. Yes writes the
 * pending writes and says what was written; No logs nothing; no answer in time says so; any other text is a comment, which starts a
 * new food task with it (the comment is read once more, and that task never asks again).
 */
import { CONFIG } from "../config.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { Kind } from "../core/runtime/types.ts";
import type { Write } from "../intake/food-build.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { type FoodInput, op } from "./food-reader.ts";
import { replyLines } from "./food-reply.ts";
import { applyWrites } from "./food-writes.ts";

/** Lower-cased, whitespace collapsed: an answer matches a button's words however they are written. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Starts a new food task on your comment: the words with the comment as their last line, and the question it is about. */
async function startComment(context: OpContext, question: string | undefined, kind: Kind): Promise<void> {
	const input = context.input as FoodInput;
	const comment: FoodInput = {
		...input,
		text: `${input.text}\n${context.answer ?? ""}`,
		rule: "comment",
		...(question === undefined ? {} : { asked: question }),
	};
	await context.effects.startTask(kind, comment, { message: { chatId: input.chatId, messageId: input.messageId }, role: "ask", at: input.sentAt });
}

/** The answer op. `food` gives the food kind, which a comment starts again. */
export function answerOp(deps: WorkflowDeps, food: () => Kind): Op {
	return op({
		name: "food.answer",
		label: "acting on your answer",
		inputs: { asked: "private", ask: "private", pending: "private" },
		outputs: {},
		effects: ["storeMeal", "supersedeMeal", "setFoodDefault", "reply", "react", "startTask"],
		run: async (context: OpContext, inputs) => {
			const asked = inputs.asked as { question: string } | null | undefined;
			if (asked === null || asked === undefined) return {};
			const input = context.input as FoodInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			const answer = context.answer;
			if (answer === undefined) {
				await context.effects.reply(message, CONFIG.intake.expiredText);
				return {};
			}
			const choice = normal(answer);
			if (choice === normal(CONFIG.weight.yesLabel)) {
				const written = applyWrites(context.effects, inputs.pending as Write[]);
				if (written.length === 0) {
					await context.effects.reply(message, CONFIG.food.notLoggedText);
					return {};
				}
				await context.effects.reply(message, replyLines(deps, written));
				await context.effects.react(message, CONFIG.telegram.reactions.success);
				return {};
			}
			if (choice === normal(CONFIG.weight.noLabel)) {
				await context.effects.reply(message, CONFIG.food.notLoggedText);
				return {};
			}
			await startComment(context, asked.question, food());
			return {};
		},
	});
}

