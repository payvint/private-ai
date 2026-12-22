/**
 * The one model step of the fields setting (ticket 19): reads your comment into the fields it turns on and off. The reading is only
 * the model's; the setting code checks it (fields-set.ts). No answer from the model is undefined.
 */
import { buildContext } from "../context/builder.ts";
import type { TaskRef } from "../core/runtime/types.ts";
import { localStep, type WorkflowDeps } from "../workflows/deps.ts";
import { FIELDS_READING } from "../intake/fields-schema.ts";
import type { FieldsReading } from "../intake/fields-set.ts";
import { FIELDS_GOAL, fieldsRules } from "./fields-prompts.ts";

/** One local model call that reads your comment. Undefined when the model gave no answer. */
export async function readComment(deps: WorkflowDeps, task: TaskRef, step: string, comment: string): Promise<FieldsReading | undefined> {
	const built = buildContext({ moment: "start", rules: fieldsRules(), tools: "No tools.", needs: "", lessons: [], message: comment, goal: FIELDS_GOAL });
	return (await localStep(deps, task, step, built, FIELDS_READING)) as FieldsReading | undefined;
}
