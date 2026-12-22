/**
 * The training workflow, as the workflow list sees it: logging a workout (training@1), your goal (goal@1), and the fields Claude may
 * see (fields@1). `/train` and the router's training parts start the log, `/profile` starts the goal and `/profile fields` the fields;
 * a reply to a training or a goal starts it again, as its amendment (tickets 17 to 19).
 */
import { wordsOf } from "../../intake/router/check.ts";
import type { Inbound } from "../../intake/take.ts";
import type { PartStart, Start, WorkflowModule } from "../core/module.ts";
import { actOp as trainingActOp } from "./log/act.ts";
import { answerOp as trainingAnswerOp } from "./log/answer.ts";
import { contextOp as trainingContextOp, type TrainingInput } from "./log/context.ts";
import { evaluateOp as trainingEvaluateOp } from "./log/evaluate.ts";
import { trainingReaderOps } from "./log/reader.ts";
import { replyOp as trainingReplyOp } from "./log/reply.ts";
import { trainingPlan } from "./log/workflow.ts";
import { briefOp } from "./plan/brief/op.ts";
import { answerOp as fieldsAnswerOp } from "./plan/fields/answer.ts";
import { askOp as fieldsAskOp } from "./plan/fields/ask.ts";
import type { FieldsInput } from "./plan/fields/set.ts";
import { fieldsPlan } from "./plan/fields/workflow.ts";
import { actOp as goalActOp, replyOp as goalReplyOp } from "./plan/goal/act.ts";
import { answerOp as goalAnswerOp } from "./plan/goal/answer.ts";
import { type GoalInput, goalReaderOps } from "./plan/goal/reader.ts";
import { goalPlan } from "./plan/goal/workflow.ts";

/** `/train`, a command, starts the training plan directly, with the words after the command as its message (ticket 17). */
function train(message: Inbound, text: string): Start {
	const words = text.replace(/^\s*\/train\b/iu, "").trim();
	const input: TrainingInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command", ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }) };
	return { kind: "training@1", input };
}

/** `/profile fields`, a command, starts the fields plan, which shows the fields Claude may see and asks about them (ticket 19). */
function fields(message: Inbound): Start {
	const input: FieldsInput = { chatId: message.chatId, messageId: message.messageId, text: "", message: "", sentAt: message.sentAt, rule: "command", mode: "show", comments: 0 };
	return { kind: "fields@1", input };
}

/**
 * `/profile`, a command, starts the goal plan with the words after the command and after "goal", as its message (ticket 18). `/profile fields`
 * starts the fields plan instead (ticket 19).
 */
function profile(message: Inbound, text: string): Start {
	const rest = text.replace(/^\s*\/profile\b/iu, "").trim();
	if (/^fields\b/iu.test(rest)) return fields(message);
	const words = rest.replace(/^goal\b/iu, "").trim();
	const input: GoalInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command", ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }) };
	return { kind: "goal@1", input };
}

/** A training part's input: the words of the part (or the whole message), and the whole message. A comment goes with the words. */
function trainingInput(start: PartStart): TrainingInput {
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

export const trainingWorkflow: WorkflowModule = {
	plans: [
		{ name: "training", version: 1, plan: trainingPlan },
		{ name: "goal", version: 1, plan: goalPlan },
		{ name: "fields", version: 1, plan: fieldsPlan },
	],
	ops: ({ deps, kindOf }) => [
		trainingContextOp(deps),
		...trainingReaderOps(deps),
		trainingActOp(),
		trainingReplyOp(deps, () => kindOf("reading@1")),
		trainingAnswerOp(deps, () => kindOf("training@1")),
		trainingEvaluateOp(deps),
		...goalReaderOps(deps),
		goalActOp(),
		goalReplyOp(deps),
		goalAnswerOp(deps, () => kindOf("goal@1")),
		briefOp(deps),
		fieldsAskOp(deps),
		fieldsAnswerOp(() => kindOf("fields@1")),
	],
	commands: { train, profile },
	parts: { training: (start) => ({ kind: "training@1", input: trainingInput(start) }) },
	amends: { "training@1": "training@1", "goal@1": "goal@1" },
};
