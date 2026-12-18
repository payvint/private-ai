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

/** A question an op asked, as its output gives it: the move's fields. */
interface Asked {
	question: string;
	choices: string[];
	deadline: number;
}

/**
 * The question in a step's output, from its `ask` field. Undefined when the field is absent or null. Throws on a malformed ask, since
 * that is a bug in the op: the question must be text, the choices text, and the deadline a number.
 */
function askOf(stepId: string, output: Record<string, unknown>): Asked | undefined {
	const ask = output.ask;
	if (ask === undefined || ask === null) return undefined;
	const { question, choices, deadline } = ask as Record<string, unknown>;
	const malformed = typeof question !== "string" || !Array.isArray(choices) || !choices.every((c) => typeof c === "string") || typeof deadline !== "number";
	if (malformed) throw new Error(`step ${stepId} gives a malformed ask`);
	return { question, choices: choices as string[], deadline };
}

/**
 * Runs one step: its op, unless its outputs are saved already. The op gets your answer to the question before, when there was one.
 * A step whose output has an ask moves to the next step with that question, its choices and its deadline. Otherwise it moves to the
 * next step, or finishes after the last. An ask from the last step throws: there is no step to answer it.
 */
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
	let output = results[step.id];
	if (output === undefined) {
		const op = catalog.get(step.op);
		if (op === undefined) throw new Error(`op ${step.op} is not in the catalog`);
		const effects = host.effectsFor(context.task, step.id);
		const opContext = { task: context.task, input: context.input, step: step.id, effects, ...(context.answer === undefined ? {} : { answer: context.answer }) };
		output = await op.run(opContext, resolveInputs(step, context.input, results));
		saveStepOutput(host.db, task, step.id, output, host.now().toISOString());
	}
	const asked = askOf(step.id, output);
	if (asked !== undefined) {
		if (next === undefined) throw new Error(`step ${step.id} asks, but it is the last step`);
		return { move: "ask", question: asked.question, deadline: asked.deadline, to: next.id, choices: asked.choices };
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
