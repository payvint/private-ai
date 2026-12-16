/**
 * The body-weight check (ticket 13). Every weight a reading finds is checked by the local model before it is stored: a lift, a
 * load or a parcel can read as a weight. The check is its own narrow call. It fails closed: when there is no answer, the caller
 * stores nothing.
 */
import { buildContext } from "../context/builder.ts";
import type { TaskRef } from "../core/runtime/types.ts";
import { CONFIG } from "../config.ts";
import { BODY_CHECK, type BodyCheck, type CheckVerdict, type Unit } from "../intake/reading-schema.ts";
import { localStep, type WorkflowDeps } from "./deps.ts";
import { BODY_CHECK_GOAL, BODY_CHECK_RULES } from "./prompts.ts";

/**
 * The model's verdict on one weight: body, not body or unsure. Undefined when it gave no answer. The check runs at the
 * temperature set for checks (models.local.checkTemperature), so the same message gets the same verdict.
 */
export async function bodyCheck(
	deps: WorkflowDeps,
	task: TaskRef,
	input: { text: string },
	value: number,
	unit: Unit,
): Promise<CheckVerdict | undefined> {
	const built = buildContext({
		moment: "start",
		rules: BODY_CHECK_RULES,
		tools: "No tools.",
		needs: `Code's reading of this message: weight ${value} ${unit}.`,
		lessons: [],
		message: input.text,
		goal: BODY_CHECK_GOAL,
	});
	const answer = (await localStep(deps, task, "check", built, BODY_CHECK, CONFIG.models.local.checkTemperature)) as BodyCheck | undefined;
	return answer?.verdict;
}
