/**
 * The ask step of the fields setting (ticket 19): asks the question the setting is at. The first question shows every field, with
 * Approve and Change. A change asks each field in turn. A comment is read by the model, and the question then shows the setting the
 * comment makes; a comment past the limit gets no question. Nothing is stored here: the answer step stores it.
 */
import { CONFIG } from "../config.ts";
import type { Op, OpContext } from "../core/ops.ts";
import { briefFields } from "../store/brief-fields.ts";
import { allFields, applyReading, commentsStop, fieldQuestion, fieldsLine, type FieldsInput, type FieldsPending } from "../intake/fields-set.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";
import { readComment } from "./fields-read.ts";

const T = CONFIG.training.brief.texts;
const MS_PER_MINUTE = 60_000;

/** The outputs of a step that asks nothing: no question, no pending answer. */
const NONE = { asked: null, ask: null, pending: null };

/** The outputs of a step that asks: the question, its choices and its deadline, and what the answer step needs to act on it. */
function asking(deps: WorkflowDeps, question: string, choices: string[], pending: FieldsPending) {
	const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * MS_PER_MINUTE;
	return { asked: { question }, ask: { question, choices, deadline }, pending };
}

/** The question for a change: the field at the index, with Yes and No. */
function changeQuestion(deps: WorkflowDeps, input: FieldsInput) {
	const index = input.index ?? 0;
	const name = allFields()[index] ?? "";
	return asking(deps, fieldQuestion(name), [CONFIG.weight.yesLabel, CONFIG.weight.noLabel], { mode: "change", index, answers: input.answers ?? [] });
}

/** The question a comment asks: the setting the reading makes, with Approve and Change. A comment past the limit, or a reading that names a field outside the list, asks nothing and says so. */
async function commentQuestion(deps: WorkflowDeps, context: OpContext, input: FieldsInput) {
	const comments = input.comments ?? 0;
	const message = { chatId: input.chatId, messageId: input.messageId };
	if (commentsStop(comments)) {
		await context.effects.reply(message, T.fieldsNothing);
		return NONE;
	}
	const baseline = input.proposed ?? briefFields(deps.db) ?? allFields();
	const reading = await readComment(deps, context.task, context.step, input.text);
	const proposed = reading === undefined ? undefined : applyReading(baseline, reading);
	if (proposed === undefined) {
		await context.effects.reply(message, T.fieldsUnread);
		return NONE;
	}
	return asking(deps, fieldsLine(proposed), [CONFIG.training.brief.texts.fieldsApprove, CONFIG.training.brief.texts.fieldsChange], { mode: "confirm", proposed, comments });
}

/** The ask op: the question the setting is at, or nothing when it asks none. */
export function askOp(deps: WorkflowDeps): Op {
	return op({
		name: "fields.ask",
		label: "asking which fields Claude may see",
		inputs: {},
		outputs: { asked: "private", ask: "private", pending: "private" },
		effects: ["reply"],
		run: async (context) => {
			const input = context.input as FieldsInput;
			const mode = input.mode ?? "show";
			if (mode === "change") return changeQuestion(deps, input);
			if (mode === "comment") return commentQuestion(deps, context, input);
			return asking(deps, fieldsLine(allFields()), [T.fieldsApprove, T.fieldsChange], { mode: "show" });
		},
	});
}
