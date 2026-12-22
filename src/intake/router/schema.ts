/**
 * The output the local model returns when it routes a message (architecture, section 4; ADR 35). It is given to ollama as the
 * schema of its reply, so the reply always parses; the gateway checks it again against the same schema. Code checks the parts
 * again (intake/router/check.ts): an "answer" part needs an open question, and a not-sure reading needs its two alternatives.
 */
import { arr, bool, obj, oneOf, opt, str } from "@earendil-works/pi-schema";
import { CONFIG } from "../../config.ts";

/** The workflows code can run. A fixed list: a kind in config that is not here fails at start. */
export const KINDS = ["weight", "food", "training", "training plan", "question or request", "feedback"] as const;
export type Kind = (typeof KINDS)[number];

/** A workflow the router can route to: its kind, and the description the router reads (from config). */
export interface Workflow {
	kind: Kind;
	description: string;
}

/**
 * Checks the workflows from config: none empty, each kind one that code can run, once, and each with a description. Throws an
 * Error that names the entry when one is not right, so a bad config fails at start.
 */
export function checkWorkflows(list: readonly { kind: string; description: string }[]): Workflow[] {
	if (list.length === 0) throw new Error("the workflows in config are empty");
	const seen = new Set<string>();
	return list.map((entry) => {
		if (!(KINDS as readonly string[]).includes(entry.kind)) throw new Error(`workflow "${entry.kind}" is not a kind code can run`);
		if (seen.has(entry.kind)) throw new Error(`workflow "${entry.kind}" is listed twice`);
		if (entry.description.trim() === "") throw new Error(`workflow "${entry.kind}" has no description`);
		seen.add(entry.kind);
		return { kind: entry.kind as Kind, description: entry.description };
	});
}

/** The workflows from config, checked. */
export const WORKFLOWS = checkWorkflows(CONFIG.intake.workflows);

/** The kinds the router may give a part: the configured workflows in config order, and "answer" for a message that answers the open question. */
export const ROUTE_KINDS: readonly string[] = [...WORKFLOWS.map((workflow) => workflow.kind), "answer"];
export type RouteKind = Kind | "answer";

export const UNITS = ["kg", "lb"] as const;
export type Unit = (typeof UNITS)[number];

/** One part of a message: the words it is copied from, and the workflow it belongs to. The router gives no values or units. */
export interface Part {
	kind: RouteKind;
	text: string;
}

const PART = obj({ kind: oneOf(ROUTE_KINDS), text: str() });

/**
 * The router's whole answer. `sure` is true when every part is clear. When it is not, `alternatives` holds the two likeliest splits,
 * each with a label that becomes a button, and `parts` is left empty.
 */
export const ROUTE = obj({
	sure: bool(),
	parts: arr(PART),
	alternatives: opt(arr(obj({ label: str(), parts: arr(PART) }))),
});

/** The router's answer as the model gives it, before code checks it. */
export interface Route {
	sure: boolean;
	parts: Part[];
	alternatives?: { label: string; parts: Part[] }[];
}
