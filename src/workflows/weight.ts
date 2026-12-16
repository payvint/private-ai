/**
 * The weight you log (architecture, section 11). A weight is stored once per task, in kilograms: a weight in pounds is converted
 * with the factor in config.json. The reading stores it, and says it in the reading's one reply.
 */
import { CONFIG } from "../config.ts";
import type { TaskRef } from "../core/runtime/types.ts";
import type { Unit } from "../intake/reading-schema.ts";
import { recordWeight } from "../store/weights.ts";
import { summarize, type WorkflowDeps } from "./deps.ts";
import { formatKg } from "./text.ts";

/** A weight in kilograms, from the value and unit the reading gave. */
export function kgOf(value: number, unit: Unit): number {
	return unit === "lb" ? value * CONFIG.weight.kgPerPound : value;
}

/** The lines a close leaves in memory: what was stored, and when. */
function summaryOf(kg: string, at: string): string {
	return [`Weight logged: ${kg} kg.`, `Measured at: ${at}.`].join("\n");
}

/**
 * Stores a weight for a task, and closes its summary. Returns the kilograms as a reply says them. A second call for the same task
 * stores nothing.
 */
export function storeWeight(deps: WorkflowDeps, task: TaskRef, value: number, unit: Unit): string {
	const at = deps.now().toISOString();
	const kilos = kgOf(value, unit);
	recordWeight(deps.db, { task: String(task), at, kg: kilos });
	const kg = formatKg(kilos);
	summarize(deps, task, summaryOf(kg, at));
	return kg;
}
