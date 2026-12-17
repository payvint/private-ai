/**
 * The plan schema (architecture, section 8). A plan is a goal and its steps. Each step runs one op, where the op runs, and its
 * inputs are references: "input.<field>" for the plan's input, or "<stepId>.<field>" for an earlier step's output. Pure: no I/O,
 * so a plan is checked before it runs.
 */
import type { Label, Op, Where } from "./ops.ts";

export interface PlanStep {
	id: string;
	where: Where;
	op: string;
	inputs: Record<string, string>;
	label?: string;
	model?: string;
	effort?: string;
}

export interface Plan {
	goal: string;
	inputLabels: Record<string, Label>;
	steps: PlanStep[];
}

/** A reference split at its first dot. The head is "input" or a step's ID. */
export function splitRef(ref: string): { head: string; field: string } {
	const dot = ref.indexOf(".");
	return dot < 0 ? { head: ref, field: "" } : { head: ref.slice(0, dot), field: ref.slice(dot + 1) };
}

/** What a reference is: the label it carries, or the reason it is wrong. */
type Reference = { label: Label } | { error: string };

function referenceOf(plan: Plan, outputs: ReadonlyMap<string, Readonly<Record<string, Label>>>, ref: string): Reference {
	const { head, field } = splitRef(ref);
	if (head === "input") {
		return Object.hasOwn(plan.inputLabels, field)
			? { label: plan.inputLabels[field] as Label }
			: { error: `${ref} is not a plan input` };
	}
	const earlier = outputs.get(head);
	if (earlier === undefined) return { error: `${ref} refers to a step that is not earlier` };
	return Object.hasOwn(earlier, field)
		? { label: earlier[field] as Label }
		: { error: `${ref} refers to an output that step ${head} does not give` };
}

/** A step must give its op exactly the inputs the op takes: none missing, none extra. */
function inputNameErrors(step: PlanStep, op: Op): string[] {
	const given = Object.keys(step.inputs);
	const missing = Object.keys(op.inputs).filter((name) => !given.includes(name));
	const extra = given.filter((name) => !Object.hasOwn(op.inputs, name));
	return [
		...missing.map((name) => `step ${step.id} gives op ${op.name} no input ${name}`),
		...extra.map((name) => `step ${step.id} gives op ${op.name} an input ${name} it does not take`),
	];
}

/**
 * The errors in a plan, one line each. Empty when the plan is fine. It refuses an op that is not in the catalog, a step that runs
 * where its op does not, a Claude step with a private input, a reference to a step that is not earlier or to an output it does not
 * give, a missing or extra input, and two steps with one ID.
 */
export function checkPlan(plan: Plan, catalog: ReadonlyMap<string, Op>): string[] {
	const errors: string[] = [];
	const outputs = new Map<string, Readonly<Record<string, Label>>>();
	const seen = new Set<string>();
	for (const step of plan.steps) {
		if (seen.has(step.id)) errors.push(`step ${step.id} is named twice`);
		seen.add(step.id);
		const op = catalog.get(step.op);
		if (op === undefined) {
			errors.push(`step ${step.id} names op ${step.op}, which is not in the catalog`);
			continue;
		}
		if (step.where !== op.where) errors.push(`step ${step.id} runs on ${step.where}, but op ${op.name} runs on ${op.where}`);
		errors.push(...inputNameErrors(step, op));
		for (const [name, ref] of Object.entries(step.inputs)) {
			const found = referenceOf(plan, outputs, ref);
			if ("error" in found) errors.push(`step ${step.id}, input ${name}: ${found.error}`);
			else if (step.where === "claude" && found.label === "private") {
				errors.push(`step ${step.id} is a Claude step, but input ${name} is private`);
			}
		}
		outputs.set(step.id, op.outputs);
	}
	return errors;
}

/** A step's inputs, read from the plan's input and the saved outputs of earlier steps. */
export function resolveInputs(
	step: PlanStep,
	planInput: unknown,
	results: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): Record<string, unknown> {
	const resolved: Record<string, unknown> = {};
	for (const [name, ref] of Object.entries(step.inputs)) {
		const { head, field } = splitRef(ref);
		resolved[name] = head === "input" ? (planInput as Record<string, unknown> | undefined)?.[field] : results[head]?.[field];
	}
	return resolved;
}
