/**
 * The training reader's read and check ops (ticket 17, round B): one local model call that reads the message as training actions, and
 * code's check of each action. Each decision is logged by its code, and each correction code checked made by its own code.
 */
import { buildContext } from "../context/builder.ts";
import type { Op } from "../core/ops.ts";
import { checkTrainingActions, type TrainingChecked, type TrainingFacts } from "../intake/training-check.ts";
import { TRAINING_ACTIONS, type TrainingModelActions } from "../intake/training-schema.ts";
import { localStep, type WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";
import { TRAINING_GOAL, TRAINING_RULES } from "./training-prompts.ts";

/** The reading the check reads: the model's actions, or none when no try gave an answer. */
export interface TrainingReading {
	ok: boolean;
	actions: TrainingModelActions["actions"];
}

/** The log code of a checked item: `training.log`, `training.change`, `training.remove`, `training.ask` or `training.none.<why>`. */
export function codeOf(item: TrainingChecked): string {
	return item.do === "none" ? `training.none.${item.why}` : `training.${item.do}`;
}

/** One local model call that reads the message as training actions. `reading.ok` is false when no try gave an answer. */
export function readOp(deps: WorkflowDeps): Op {
	return op({
		name: "training.read",
		label: "reading your message",
		where: "mac",
		inputs: { message: "private", needs: "private" },
		outputs: { reading: "private" },
		run: async (context, inputs) => {
			const built = buildContext({
				moment: "start",
				rules: TRAINING_RULES,
				tools: "No tools.",
				needs: String(inputs.needs),
				lessons: [],
				message: String(inputs.message),
				goal: TRAINING_GOAL,
			});
			const value = (await localStep(deps, context.task, context.step, built, TRAINING_ACTIONS)) as TrainingModelActions | undefined;
			const reading: TrainingReading = value === undefined ? { ok: false, actions: [] } : { ok: true, actions: value.actions };
			return { reading };
		},
	});
}

/** Checks each action code can check, and logs each decision by its code, and each correction by its own code. */
export function checkOp(deps: WorkflowDeps): Op {
	return op({
		name: "training.check",
		label: "checking your training",
		where: "mac",
		inputs: { reading: "private", facts: "private" },
		outputs: { checked: "private" },
		run: async (context, inputs) => {
			const reading = inputs.reading as TrainingReading;
			const facts = inputs.facts as TrainingFacts;
			const checked: TrainingChecked[] = reading.ok ? checkTrainingActions(reading.actions, facts) : [{ do: "none", why: "no_reading" }];
			for (const item of checked) {
				const task = String(context.task);
				deps.log.write({ level: "info", component: "intake", task, code: codeOf(item) });
				if (item.do === "log") {
					for (const correction of item.corrected) deps.log.write({ level: "info", component: "intake", task, code: `training.corrected.${correction}` });
				}
			}
			return { checked };
		},
	});
}

/** The two ops that read a message: the read and the check. */
export function trainingReaderOps(deps: WorkflowDeps): Op[] {
	return [readOp(deps), checkOp(deps)];
}
