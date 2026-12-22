/**
 * The goal plan's read and check ops (ticket 18): one local model call that reads `/profile goal` into fields, and code's check of them.
 * No words at all (`/profile`) read nothing: the check shows your goal. A read with no answer from the model is none.
 */
import { buildContext } from "../context/builder.ts";
import type { Op } from "../core/ops.ts";
import { checkGoal, type GoalChecked, type GoalFields } from "../intake/goal-check.ts";
import { GOAL_FIELDS } from "../intake/goal-schema.ts";
import { localStep, type WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";
import { GOAL_GOAL, GOAL_RULES } from "./goal-prompts.ts";

/** The input the plan `goal@1` starts with: the words, the message, when it was sent, and the question it asks (a comment on it). */
export interface GoalInput {
	chatId: number;
	messageId: number;
	text: string;
	message: string;
	sentAt: string;
	replyTo?: number;
	rule: "command" | "reply" | "read" | "comment";
	/** The question the assistant asked, when your comment on it is this message. */
	asked?: string;
}

/** The reading the check reads: the model's fields, or none when the words had none (null: no words, so show). */
export interface GoalReading {
	ok: boolean;
	fields: GoalFields | null;
}

/** One local model call that reads the words as a goal. No words make no call. */
export function readOp(deps: WorkflowDeps): Op {
	return op({
		name: "goal.read",
		label: "reading your goal",
		inputs: { text: "private", message: "private" },
		outputs: { reading: "private" },
		run: async (context, inputs) => {
			const words = String(inputs.text).trim();
			if (words === "") return { reading: { ok: true, fields: null } as GoalReading };
			const built = buildContext({
				moment: "start",
				rules: GOAL_RULES,
				tools: "No tools.",
				needs: "",
				lessons: [],
				message: String(inputs.message),
				goal: GOAL_GOAL,
			});
			const value = (await localStep(deps, context.task, context.step, built, GOAL_FIELDS)) as GoalFields | undefined;
			const reading: GoalReading = value === undefined ? { ok: false, fields: null } : { ok: true, fields: value };
			return { reading };
		},
	});
}

/** Code's check of the reading against your words, with the sent time and zone. The check is logged by its decision. */
export function checkOp(deps: WorkflowDeps): Op {
	return op({
		name: "goal.check",
		label: "checking your goal",
		inputs: { reading: "private", text: "private", sentAt: "private" },
		outputs: { checked: "private" },
		run: async (context, inputs) => {
			const reading = inputs.reading as GoalReading;
			const fields = reading.ok ? reading.fields : undefined;
			const checked: GoalChecked = checkGoal(fields, String(inputs.text), String(inputs.sentAt), deps.zone);
			deps.log.write({ level: "info", component: "intake", task: String(context.task), code: `goal.${checked.do}` });
			return { checked };
		},
	});
}

/** The two ops that read a goal: the read and the check. */
export function goalReaderOps(deps: WorkflowDeps): Op[] {
	return [readOp(deps), checkOp(deps)];
}
