/**
 * The goal plan's answer step (ticket 18): when the reply asked a question, your answer is acted on. Yes stores the goal, and a time
 * button stores it with that time; No sets nothing; no answer in time says so; any other text is a comment, which starts a new goal
 * task with it.
 */
import { CONFIG } from "../config.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { Kind } from "../core/runtime/types.ts";
import type { Goal } from "../intake/goal-format.ts";
import { goalLine, durationText } from "../intake/goal-format.ts";
import { GOAL_ID } from "../store/goal.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";
import type { GoalInput } from "./goal-reader.ts";
import type { GoalPending } from "./goal-act.ts";

const TEXTS = CONFIG.training.texts;

/** Lower-cased, whitespace collapsed: an answer matches a button's words however they are written. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/gu, " ").trim();
}

/** Stores the goal (the effect), and says it. */
async function store(context: OpContext, deps: WorkflowDeps, goal: Goal): Promise<Record<string, never>> {
	const input = context.input as GoalInput;
	const message = { chatId: input.chatId, messageId: input.messageId };
	context.effects.putFact(GOAL_ID, JSON.stringify(goal));
	await context.effects.reply(message, goalLine(goal, input.sentAt, deps.zone));
	await context.effects.react(message, CONFIG.telegram.reactions.success);
	return {};
}

/** The goal a button answers: a Yes stores the sure goal, and a time button stores the goal with that time. Undefined for any other text. */
function chosenGoal(pending: GoalPending, choice: string): Goal | "no" | undefined {
	if (pending.kind === "time") {
		const seconds = pending.options.find((option) => normal(durationText(option)) === choice);
		return seconds === undefined ? undefined : { ...pending.goal, seconds };
	}
	if (choice === normal(CONFIG.weight.yesLabel)) return pending.goal;
	return choice === normal(CONFIG.weight.noLabel) ? "no" : undefined;
}

/** Starts a new goal task on your comment: the words with the comment as their last line, and the question it is about. */
async function startComment(context: OpContext, question: string, kind: Kind): Promise<void> {
	const input = context.input as GoalInput;
	const comment: GoalInput = { ...input, text: `${input.text}\n${context.answer ?? ""}`, rule: "comment", asked: question };
	await context.effects.startTask(kind, comment, { message: { chatId: input.chatId, messageId: input.messageId }, role: "ask", at: input.sentAt });
}

/** The answer op. `goal` gives the goal kind, which a comment starts again. */
export function answerOp(deps: WorkflowDeps, goal: () => Kind): Op {
	return op({
		name: "goal.answer",
		label: "acting on your answer",
		inputs: { asked: "private", ask: "private", pending: "private" },
		outputs: {},
		effects: ["putFact", "reply", "react", "startTask"],
		run: async (context: OpContext, inputs) => {
			const asked = inputs.asked as { question: string } | null | undefined;
			if (asked === null || asked === undefined) return {};
			const input = context.input as GoalInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			if (context.answer === undefined) {
				await context.effects.reply(message, CONFIG.intake.expiredText);
				return {};
			}
			const chosen = chosenGoal(inputs.pending as GoalPending, normal(context.answer));
			if (chosen === "no") {
				await context.effects.reply(message, TEXTS.goalNothingText);
				return {};
			}
			if (chosen !== undefined) return store(context, deps, chosen);
			await startComment(context, asked.question, goal());
			return {};
		},
	});
}
