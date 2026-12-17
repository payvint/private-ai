/**
 * The output the local model returns when it routes a message (architecture, section 4; ADR 35). It is given to ollama as the
 * schema of its reply, so the reply always parses; the gateway checks it again against the same schema. Code checks the parts
 * again (intake/route.ts): an "answer" part needs an open question, and a not-sure reading needs its two alternatives.
 */
import { arr, bool, obj, oneOf, str } from "@earendil-works/pi-schema";

/** The workflows a message part can belong to. A fixed list, so code can check what the model returns. */
export const KINDS = ["weight", "food", "training", "training plan", "question or request", "feedback"] as const;
export type Kind = (typeof KINDS)[number];

/** The kinds the router may give a part: the workflows, and "answer" for a message that answers the open question. */
export const ROUTE_KINDS = [...KINDS, "answer"] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];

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
	alternatives: arr(obj({ label: str(), parts: arr(PART) })),
});

/** The router's answer as the model gives it, before code checks it. */
export interface Route {
	sure: boolean;
	parts: Part[];
	alternatives: { label: string; parts: Part[] }[];
}
