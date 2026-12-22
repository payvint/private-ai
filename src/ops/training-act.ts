/**
 * The act step of the training reader (ticket 17, round B): plans the writes of the checked items (training-build.ts), makes the sure
 * ones through the effects, and holds the one question (with what its answer writes) when a reading is not sure or a number needs its
 * unit. The reply and the answer step read what this step gives.
 */
import type { Effects } from "../core/effects.ts";
import type { Op } from "../core/ops.ts";
import type { Training, CurrentTraining } from "../store/trainings.ts";
import type { TrainingChecked } from "../intake/training-check.ts";
import { planTraining, type TrainingQuestion, type TrainingWrite, type UnitEntry } from "../intake/training-build.ts";
import type { TrainingFacts } from "../intake/training-check.ts";
import { op } from "./food-reader.ts";

/** What a write did, as the reply says it: a training logged, a training changed (its new value), or one removed. */
export type Written = { kind: "log"; at: string; training: Training } | { kind: "updated"; at: string; training: Training } | { kind: "removed"; at: string };

/** The write a question holds for its answer: a confirmed write, or a unit with its two readings. */
export type Pending = TrainingWrite | UnitEntry;

/** Makes each write through the effects, in order, and says what each did. A change supersedes the shown training with its replacement. */
export function applyTrainingWrites(effects: Effects, writes: readonly TrainingWrite[]): Written[] {
	return writes.map((write): Written => {
		if (write.do === "store") {
			effects.storeTraining(write.at, write.training);
			return { kind: "log", at: write.at, training: write.training };
		}
		if (write.do === "change") {
			effects.supersedeTraining(write.id, { at: write.at, training: write.training });
			return { kind: "updated", at: write.at, training: write.training };
		}
		effects.supersedeTraining(write.id, undefined);
		return { kind: "removed", at: write.at };
	});
}

/** The pending value a question keeps: the write of a confirmation, or the unit entry. */
function pendingOf(question: TrainingQuestion | undefined): Pending | undefined {
	if (question === undefined) return undefined;
	return question.kind === "confirm" ? question.write : question.entry;
}

/** The act op: plans the writes, makes the sure ones, and holds the question's pending value. */
export function actOp(): Op {
	return op({
		name: "training.act",
		label: "saving your training",
		inputs: { checked: "private", shown: "private", facts: "private" },
		outputs: { written: "private", pending: "private", question: "private", extra: "private" },
		effects: ["storeTraining", "supersedeTraining"],
		run: async (context, inputs) => {
			const checked = inputs.checked as TrainingChecked[];
			const shown = inputs.shown as Record<number, CurrentTraining>;
			const facts = inputs.facts as TrainingFacts;
			const plan = planTraining(checked, shown, facts.sentAt);
			const written = applyTrainingWrites(context.effects, plan.writes);
			const question = plan.question;
			return {
				written,
				pending: pendingOf(question) ?? null,
				question: question ?? null,
				extra: plan.extra,
			};
		},
	});
}
