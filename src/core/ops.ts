/**
 * An op (architecture, section 8): one step a plan can run. An op says where it runs, what it takes and gives (each with a label:
 * private or public), and which effects it may have. It never decides what runs next: the plan does.
 */
import type { Effects } from "./effects.ts";
import type { TaskRef } from "./runtime/types.ts";

/** A label on an input or output. Only "public" may reach Claude. The same words the labels file uses. */
export type Label = "private" | "public";

/** Where a step runs: on the Mac, or in a Claude step. */
export type Where = "mac" | "claude";

export interface OpContext {
	task: TaskRef;
	/** The plan's input, as the task started with it. */
	input: unknown;
	/** The plan step this op runs in, such as "store". Its effects are keyed by it. */
	step: string;
	/** The only way the op changes anything outside its own step record (ticket 41). */
	effects: Effects;
	/** Your answer to the question the step before asked: a button's words, or what you typed. Undefined when no question was asked, or none came in time. */
	answer?: string;
}

export interface Op {
	/** The name a plan step gives, such as "weight.store". */
	name: string;
	/** Short words for notes, such as "storing your weight". */
	label: string;
	where: Where;
	inputs: Readonly<Record<string, Label>>;
	outputs: Readonly<Record<string, Label>>;
	/** Effects by name only, as the Effects interface names them. */
	effects: readonly string[];
	run(context: OpContext, inputs: Record<string, unknown>): Promise<Record<string, unknown>>;
}

/** Builds an op with the defaults: it runs on the Mac and declares no effects, unless `fields` says otherwise. */
export function op(fields: Omit<Op, "effects" | "where"> & { where?: Op["where"]; effects?: readonly string[] }): Op {
	return { effects: [], where: "mac", ...fields };
}
