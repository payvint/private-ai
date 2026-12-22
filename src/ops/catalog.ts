/**
 * The ops every fixed plan uses (ticket 40). Each op is the logic the workflows used to run inline: storing a weight, saying it, and
 * the weight trend, computed in code and then written. The plans name these ops; no op decides what runs next.
 */
import { CONFIG } from "../config.ts";
import type { Label, Op } from "../core/ops.ts";
import type { Unit } from "../intake/reading-schema.ts";
import type { Message, WorkflowDeps } from "../workflows/deps.ts";
import { replyFor } from "../workflows/reply.ts";
import { trendFacts, trendOf, weightLines } from "../workflows/trend.ts";
import { fill } from "../workflows/text.ts";
import { weightsSince } from "../store/weights.ts";
import { dayWord } from "../core/day.ts";
import type { Kind } from "../core/runtime/types.ts";
import { weightReaderOps } from "./weight-reader.ts";
import { foodReaderOps } from "./food-reader.ts";
import { matchOp } from "./food-match.ts";
import { actOp } from "./food-writes.ts";
import { replyOp } from "./food-reply.ts";
import { answerOp } from "./food-answer.ts";
import { contextOp as trainingContextOp } from "./training-context.ts";
import { trainingReaderOps } from "./training-reader.ts";
import { actOp as trainingActOp } from "./training-act.ts";
import { replyOp as trainingReplyOp } from "./training-reply.ts";
import { answerOp as trainingAnswerOp } from "./training-answer.ts";
import { evaluateOp as trainingEvaluateOp } from "./training-evaluate.ts";
import { goalReaderOps } from "./goal-reader.ts";
import { actOp as goalActOp, replyOp as goalReplyOp } from "./goal-act.ts";
import { answerOp as goalAnswerOp } from "./goal-answer.ts";
import { briefOp } from "./training-brief.ts";
import { askOp as fieldsAskOp } from "./fields-ask.ts";
import { answerOp as fieldsAnswerOp } from "./fields-answer.ts";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** When the message was sent, from a plan's input. A plan started before ticket 39 has none, so the clock is read instead. */
function sentAtOf(input: unknown, deps: WorkflowDeps): string {
	return (input as { sentAt?: string }).sentAt ?? deps.now().toISOString();
}

/** The message a plan's input names: where a reply goes. */
function messageOf(input: unknown): Message {
	const { chatId, messageId } = input as Message;
	return { chatId, messageId };
}

function op(fields: Omit<Op, "effects"> & { effects?: readonly string[] }): Op {
	return { effects: [], ...fields };
}

/** Stores a weight once per task. Output: the kilograms, as the reply says them. */
function weightStore(deps: WorkflowDeps): Op {
	return op({
		name: "weight.store",
		label: "storing your weight",
		where: "mac",
		inputs: { value: "private", unit: "private" },
		outputs: { kg: "private" },
		effects: ["storeWeight"],
		run: async (context, inputs) => ({
			kg: context.effects.storeWeight(inputs.value as number, inputs.unit as Unit, sentAtOf(context.input, deps)),
		}),
	});
}

/** Says the stored weight as a reply to your message, and marks the message done. */
function weightReply(deps: WorkflowDeps): Op {
	return op({
		name: "weight.reply",
		label: "telling you the weight",
		where: "mac",
		inputs: { kg: "private" },
		outputs: {},
		effects: ["reply", "react"],
		run: async (context, inputs) => {
			const message = messageOf(context.input);
			const day = dayWord(sentAtOf(context.input, deps), deps.now(), deps.zone);
			await context.effects.reply(message, fill(CONFIG.weight.storedLine, { kg: String(inputs.kg), day }));
			await context.effects.react(message, CONFIG.telegram.reactions.success);
			return {};
		},
	});
}

/** The trend facts, computed in code: the lines a reply may use, the count of weights, and the average (or "none"). */
function trendCompute(deps: WorkflowDeps): Op {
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
function trendReply(deps: WorkflowDeps): Op {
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

/** The reading kind before the workflows are built: an amendment runs only once they are, so this is never called. */
function noReading(): Kind {
	throw new Error("the reading kind is not built yet");
}

/** The training kind before the workflows are built: a comment on a training question runs only once they are, so this is never called. */
function noTraining(): Kind {
	throw new Error("the training kind is not built yet");
}

/** The goal kind before the workflows are built: a comment on a goal question runs only once they are, so this is never called. */
function noGoal(): Kind {
	throw new Error("the goal kind is not built yet");
}

/** The fields kind before the workflows are built: a change or a comment on the fields runs only once they are, so this is never called. */
function noFields(): Kind {
	throw new Error("the fields kind is not built yet");
}

/** The food kind before the workflows are built: a comment on a food question runs only once they are, so this is never called. */
function noFood(): Kind {
	throw new Error("the food kind is not built yet");
}

/**
 * Every op of the catalog, by name. `reading` gives the reading kind, which an amendment that is not a change starts (ticket 43);
 * `reader` the weight reader's kind, `food` the food plan's kind, which a comment on its question starts again (ticket 16),
 * `training` the training plan's kind, which a comment on its question starts again (ticket 17), and `goal` the goal plan's kind (ticket 18).
 */
export function catalogOf(
	deps: WorkflowDeps,
	reading: () => Kind = noReading,
	reader: () => Kind = noReading,
	food: () => Kind = noFood,
	training: () => Kind = noTraining,
	goal: () => Kind = noGoal,
	fields: () => Kind = noFields,
): ReadonlyMap<string, Op> {
	const ops = [
		weightStore(deps),
		weightReply(deps),
		trendCompute(deps),
		trendReply(deps),
		...weightReaderOps(deps, reading, reader),
		...foodReaderOps(deps),
		matchOp(deps),
		actOp(deps),
		replyOp(deps, reading),
		answerOp(deps, food),
		trainingContextOp(deps),
		...trainingReaderOps(deps),
		trainingActOp(),
		trainingReplyOp(deps, reading),
		trainingAnswerOp(deps, training),
		trainingEvaluateOp(deps),
		...goalReaderOps(deps),
		goalActOp(),
		goalReplyOp(deps),
		goalAnswerOp(deps, goal),
		briefOp(deps),
		fieldsAskOp(deps),
		fieldsAnswerOp(fields),
	];
	return new Map(ops.map((entry) => [entry.name, entry]));
}
