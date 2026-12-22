/**
 * The op catalog (ticket 40): every op of every workflow, by name. Each workflow declares its own ops in its folder's index.ts, and
 * the workflow list (src/workflows/index.ts) gives them here. The plans name these ops; no op decides what runs next.
 */
import type { Op } from "../../core/ops.ts";
import type { Kind } from "../../core/runtime/types.ts";
import { WORKFLOWS } from "../index.ts";
import type { WorkflowDeps } from "./deps.ts";
import type { WorkflowModule } from "./module.ts";

/** A kind asked for before the workflows build it: an op that starts one runs only once they are, so this is never called. */
export function notBuilt(label: string): Kind {
	throw new Error(`the ${label.replace(/@.*$/u, "")} kind is not built yet (${label})`);
}

/**
 * Every op of the workflows, by name. `kindOf` gives a kind by its label, such as "reading@1": an op asks for it when it runs, since
 * the kinds are built after the catalog. Two ops with one name throw.
 */
export function catalogOf(deps: WorkflowDeps, kindOf: (label: string) => Kind = notBuilt, modules: readonly WorkflowModule[] = WORKFLOWS): ReadonlyMap<string, Op> {
	const catalog = new Map<string, Op>();
	for (const op of modules.flatMap((module) => module.ops({ deps, kindOf }))) {
		if (catalog.has(op.name)) throw new Error(`two ops are named ${op.name}`);
		catalog.set(op.name, op);
	}
	return catalog;
}
