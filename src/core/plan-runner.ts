/**
 * The runner for fixed plans (architecture, section 4; ticket 40). A plan becomes a task kind with one phase per step, named by the
 * step's ID. A phase runs its op, saves the op's outputs, and moves on; a step whose outputs are saved already does not run again.
 */
import type { DatabaseSync } from "node:sqlite";
import { saveStepOutput, stepOutputs } from "../store/step-results.ts";
import type { Effects } from "./effects.ts";
import type { Op } from "./ops.ts";
import { checkPlan, type Plan, type PlanStep, resolveInputs } from "./plan.ts";
import type { Kind, Move, Phase, PhaseContext, TaskRef } from "./runtime/types.ts";

export interface StepHost {
	db: DatabaseSync;
	now: () => Date;
	/** The effects of a step of a task. The real ones record and send; a replay gets the recording ones (ticket 41). */
	effectsFor: (task: TaskRef, step: string) => Effects;
}

/** A step's place in its plan, for a note: its number, the plan's total, and the words for it. */
export interface StepPosition {
	n: number;
	total: number;
	label: string;
}

/** Runs one step: its op, unless its outputs are saved already. Then the next step, or the finish after the last. */
async function runStep(
	host: StepHost,
	catalog: ReadonlyMap<string, Op>,
	name: string,
	step: PlanStep,
	next: PlanStep | undefined,
	context: PhaseContext,
): Promise<Move> {
	const task = String(context.task);
	const results = stepOutputs(host.db, task);
	if (results[step.id] === undefined) {
		const op = catalog.get(step.op);
		if (op === undefined) throw new Error(`op ${step.op} is not in the catalog`);
		const effects = host.effectsFor(context.task, step.id);
		const output = await op.run({ task: context.task, input: context.input, step: step.id, effects }, resolveInputs(step, context.input, results));
		saveStepOutput(host.db, task, step.id, output, host.now().toISOString());
	}
	return next === undefined ? { move: "finish", result: name } : { move: "next", to: next.id };
}

/**
 * The task kind a fixed plan runs as. A plan with errors is a bug, so building it throws: the errors are named in the message.
 */
export function planKind(name: string, version: number, plan: Plan, catalog: ReadonlyMap<string, Op>, host: StepHost): Kind {
	const errors = checkPlan(plan, catalog);
	if (errors.length > 0) throw new Error(`plan ${name}@${version} is wrong: ${errors.join("; ")}`);
	const first = plan.steps[0];
	if (first === undefined) throw new Error(`plan ${name}@${version} has no steps`);
	const phases: Record<string, Phase> = {};
	plan.steps.forEach((step, index) => {
		phases[step.id] = (context) => runStep(host, catalog, name, step, plan.steps[index + 1], context);
	});
	return { name, version, first: first.id, phases };
}

/** The position of a live task's step, when its kind is a fixed plan. `kind` is the kind's label, such as "weight@1". */
export function positionOfKind(
	plans: Readonly<Record<string, Plan>>,
	catalog: ReadonlyMap<string, Op>,
	kind: string,
	step: string,
): StepPosition | undefined {
	const plan = plans[kind.split("@")[0] ?? ""];
	return plan === undefined ? undefined : positionOf(plan, catalog, step);
}

/** Where a step sits in its plan, with its label, or its op's label when the step has none. Undefined when the plan lacks it. */
export function positionOf(plan: Plan, catalog: ReadonlyMap<string, Op>, stepId: string): StepPosition | undefined {
	const index = plan.steps.findIndex((step) => step.id === stepId);
	const step = plan.steps[index];
	if (step === undefined) return undefined;
	return { n: index + 1, total: plan.steps.length, label: step.label ?? catalog.get(step.op)?.label ?? step.op };
}
