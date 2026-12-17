/**
 * The types of the model gateway (architecture, section 7). A step is a kind from the model table, a lane class, and
 * labelled items. Claude only ever sees items the gateway has checked, so callers never pass a raw prompt string.
 */
import type { JsonSchema } from "@earendil-works/pi-schema";
import type { Klass } from "../core/classes.ts";
import type { Level } from "../privacy/admit.ts";

/** One piece of a request. `part` says whether it is the rules (the system prompt) or the content. */
export interface Item {
	label: string;
	part: "rules" | "content";
	text: string;
}

/** The text of one part of a request, with its version (the hash of the text) and its label. */
export interface PartText {
	version: string;
	name: string;
	label: string;
	text: string;
}

export interface Tokens {
	input?: number;
	output?: number;
	cache?: number;
}

export interface StepRequest {
	/** A row of the model table in config.json. */
	kind: string;
	/** The class of work, which decides when the step starts in its lane. */
	klass: Klass;
	/** True for the nightly run's steps: while exclusive mode is on, only these start. */
	nightly?: boolean;
	task?: string;
	step?: string;
	items: readonly Item[];
	/** The model and effort the plan asks for, for a Claude step. Undefined means the table's own. */
	asked?: Level;
	/** The JSON schema of the step's output, where it has one. */
	schema?: JsonSchema;
	/** The sampling temperature of a local step. Undefined leaves the model's default. */
	temperature?: number;
	/** The manifest of the context the items were built from, kept with the call record. */
	manifest?: unknown;
	/** The text of each part of the context, stored by the gateway with the manifest. */
	texts?: readonly PartText[];
}

export type Outcome =
	| { status: "done"; value: unknown; callId: number }
	| { status: "refused"; reason: string; callId: number }
	| { status: "failed"; reason: string; callId: number };
