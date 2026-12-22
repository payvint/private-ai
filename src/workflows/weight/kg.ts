/**
 * The weight you log (architecture, section 11). A weight is stored once per task, in kilograms: a weight in pounds is converted
 * with the factor in config.json. The weight plan stores it through the effects (ticket 41) and replies on its own (ticket 40).
 */
import { CONFIG } from "../../config.ts";
import type { TaskRef } from "../../core/runtime/types.ts";
import type { Unit } from "../../intake/router/schema.ts";
import { summarize, type WorkflowDeps } from "../core/deps.ts";
import { formatKg } from "../core/text.ts";

/** A weight in kilograms, from the value and unit the reading gave. A pound weight is rounded to one decimal, as the reply shows it. */
export function kgOf(value: number, unit: Unit): number {
	return unit === "lb" ? Math.round(value * CONFIG.weight.kgPerPound * 10) / 10 : value;
}

/** The lines a close leaves in memory: what was stored, and when. */
function summaryOf(kg: string, at: string): string {
	return [`Weight logged: ${kg} kg.`, `Measured at: ${at}.`].join("\n");
}

/**
 * Closes a task's weight, measured at `at`: writes its summary to memory, and returns the kilograms as a reply says them. The
 * summary is written once per task, so a close that runs again does nothing new. The weight row is written by the effects.
 */
export function closeWeight(deps: WorkflowDeps, task: TaskRef, value: number, unit: Unit, at: string): string {
	const kg = formatKg(kgOf(value, unit));
	summarize(deps, task, summaryOf(kg, at));
	return kg;
}
