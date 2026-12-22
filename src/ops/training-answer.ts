/**
 * The answer step of the training reader (ticket 17, round B): when the reply asked a question, your answer is acted on. Yes writes the
 * pending write, and each unit writes its reading; No logs nothing; no answer in time says so; any other text is a comment, which starts
 * a new training task with it (the comment is read once more, and that task never asks again).
 */
import { CONFIG } from "../config.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { Kind } from "../core/runtime/types.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";
import { lineOf } from "./training-reply.ts";
import { applyTrainingWrites, type Pending } from "./training-act.ts";
import type { TrainingInput } from "./training-context.ts";
import type { TrainingWrite, UnitEntry } from "../intake/training-build.ts";

const TEXTS = CONFIG.training.texts;

/** Lower-cased, whitespace collapsed: an answer matches a button's words however they are written. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Starts a new training task on your comment: the words with the comment as their last line, and the question it is about. */
async function startComment(context: OpContext, question: string, kind: Kind): Promise<void> {
	const input = context.input as TrainingInput;
	const comment: TrainingInput = { ...input, text: `${input.text}\n${context.answer ?? ""}`, rule: "comment", asked: question };
	await context.effects.startTask(kind, comment, { message: { chatId: input.chatId, messageId: input.messageId }, role: "ask", at: input.sentAt });
}

/** The answer op. `training` gives the training kind, which a comment starts again. */
export function answerOp(deps: WorkflowDeps, training: () => Kind): Op {
	return op({
		name: "training.answer",
		label: "acting on your answer",
		inputs: { asked: "private", ask: "private", pending: "private" },
		outputs: {},
		effects: ["storeTraining", "supersedeTraining", "reply", "react", "startTask"],
		run: async (context: OpContext, inputs) => {
			const asked = inputs.asked as { question: string; unit?: boolean } | null | undefined;
			if (asked === null || asked === undefined) return {};
			const input = context.input as TrainingInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			const answer = context.answer;
			if (answer === undefined) {
				await context.effects.reply(message, CONFIG.intake.expiredText);
				return {};
			}
			const choice = normal(answer);
			const pending = inputs.pending as Pending;
			if (asked.unit === true) {
				const unit = pending as UnitEntry;
				if (choice === normal(TEXTS.unitKm)) return sayWrite(context, deps, message, unit.km);
				if (choice === normal(TEXTS.unitMin)) return sayWrite(context, deps, message, unit.min);
			} else {
				if (choice === normal(CONFIG.weight.yesLabel)) return sayWrite(context, deps, message, pending as TrainingWrite);
				if (choice === normal(CONFIG.weight.noLabel)) {
					await context.effects.reply(message, TEXTS.nothingText);
					return {};
				}
			}
			await startComment(context, asked.question, training());
			return {};
		},
	});
}

/** Makes one held write and says what it did; a write that is not there says nothing was logged. */
async function sayWrite(context: OpContext, deps: WorkflowDeps, message: { chatId: number; messageId: number }, write: TrainingWrite | undefined): Promise<Record<string, never>> {
	if (write === undefined) {
		await context.effects.reply(message, TEXTS.nothingText);
		return {};
	}
	const written = applyTrainingWrites(context.effects, [write]);
	await context.effects.reply(message, written.map((item) => lineOf(deps, item)).join("\n"));
	await context.effects.react(message, CONFIG.telegram.reactions.success);
	return {};
}
