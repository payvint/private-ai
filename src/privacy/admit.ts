/**
 * The gateway's checks before a step runs (architecture, section 8; ADRs 10 and 11): the labels a Claude step may carry,
 * the table's cap on model and effort, and the monthly cap on the service's Claude use. Pure, so the tests need no model
 * and no database. Local steps (side "mac") may read private items; they are never refused for labels.
 */
import { describeFailure, labelFailure, type Labelled } from "./labels.ts";

/** A model and an effort level, both names from config.json. */
export interface Level {
	model: string;
	effort: string;
}

/** The orders config.json gives the model names and the effort levels, smallest first. */
export interface Scale {
	models: readonly string[];
	efforts: readonly string[];
}

export type Entry = { side: "mac" } | { side: "claude"; model: string; effort: string; cap: Level };

export type Admission = { ok: true } | { ok: false; reason: string };

export interface AdmitInput {
	entry: Entry;
	items: readonly Labelled[];
	/** What the step asks for; undefined means the table's default. */
	asked: Level | undefined;
	scale: Scale;
	/** The service's Claude cost so far this month, in dollars. */
	spentThisMonth: number;
	monthlyCapUsd: number;
}

/** A name's place in its scale, or -1 when the scale does not have it. */
function place(value: string, order: readonly string[]): number {
	return order.indexOf(value);
}

/**
 * True when `asked` is no bigger than `cap`: a model no later in the scale, an effort no higher. A name outside the scale
 * is not within any cap (fail closed). A cap name outside the scale has place -1, and no level is at or below -1, so the
 * comparison alone refuses it.
 */
export function withinCap(asked: Level, cap: Level, scale: Scale): boolean {
	const model = place(asked.model, scale.models);
	const effort = place(asked.effort, scale.efforts);
	if (model === -1 || effort === -1) return false;
	return model <= place(cap.model, scale.models) && effort <= place(cap.effort, scale.efforts);
}

function refuse(reason: string): Admission {
	return { ok: false, reason };
}

/** Labels first: a private item never reaches Claude, whatever else the step asks for. */
function labelsAllow(items: readonly Labelled[]): Admission {
	const failure = labelFailure(items);
	return failure === undefined ? { ok: true } : refuse(describeFailure(failure));
}

function capAllows(entry: Extract<Entry, { side: "claude" }>, asked: Level | undefined, scale: Scale): Admission {
	const wanted = asked ?? { model: entry.model, effort: entry.effort };
	return withinCap(wanted, entry.cap, scale) ? { ok: true } : refuse("asks for a model or effort above the cap, which needs your OK");
}

function budgetAllows(spent: number, cap: number): Admission {
	return spent < cap ? { ok: true } : refuse("the service's monthly cap on Claude is reached");
}

/** Decides whether a step may run. The first refusal is the reason, and the caller logs it. */
export function admit(input: AdmitInput): Admission {
	if (input.entry.side === "mac") return { ok: true };
	const checks = [
		labelsAllow(input.items),
		capAllows(input.entry, input.asked, input.scale),
		budgetAllows(input.spentThisMonth, input.monthlyCapUsd),
	];
	return checks.find((check) => !check.ok) ?? { ok: true };
}
