/**
 * Code's decision after the local model's check (architecture, section 4). The verdict carries the model's values, and code's
 * drafts are compared with them: where the model overrules code, the overrule is returned, so it can be logged. Where the
 * model is not sure, the decision is a question with the two readings as buttons. This file is pure.
 */
import type { DraftWeight } from "./draft.ts";
import type { Kind, ModelPart, ModelReading, Unit } from "./reading-schema.ts";

export interface Part {
	kind: Kind;
	text: string;
	value?: number;
	unit?: Unit;
}

/** A place where the model read something other than code did. `code` is what code read; `model` is what the model read. */
export interface Overrule {
	code: string;
	model: string;
	text: string;
}

export type Verdict =
	| { status: "split"; parts: Part[]; overrules: Overrule[] }
	| { status: "ask"; labels: string[]; readings: Part[][] }
	| { status: "failed"; reason: string };

/** A model part, as a verdict's part. Its values are the model's. */
function partOf(part: ModelPart): Part {
	return { kind: part.kind, text: part.text, value: part.value, unit: part.unit };
}

/** The drafts the model did not keep as a weight, and the weights it read that code did not. */
function overrules(drafts: readonly DraftWeight[], parts: readonly ModelPart[]): Overrule[] {
	const read = [...new Set(parts.map((part) => part.kind))].join(", ");
	const missed = drafts
		.filter((draft) => !parts.some((part) => part.kind === "weight" && part.value === draft.value))
		.map((draft) => ({ code: `weight ${draft.value} ${draft.unit}`, model: read, text: draft.text }));
	const added = parts
		.filter((part) => part.kind === "weight" && !drafts.some((draft) => draft.value === part.value))
		.map((part) => ({ code: "no weight", model: "weight", text: part.text }));
	return [...missed, ...added];
}

/** A weight with no value or no unit cannot be stored, so the reading fails rather than storing a guess. */
function unusable(parts: readonly ModelPart[]): string | undefined {
	const bad = parts.find((part) => part.kind === "weight" && (part.value === undefined || part.unit === undefined));
	return bad === undefined ? undefined : "a weight without a value or unit";
}

function split(drafts: readonly DraftWeight[], model: ModelReading): Verdict {
	if (model.parts.length === 0) return { status: "failed", reason: "no parts" };
	const reason = unusable(model.parts);
	if (reason !== undefined) return { status: "failed", reason };
	return { status: "split", parts: model.parts.map(partOf), overrules: overrules(drafts, model.parts) };
}

function ask(model: ModelReading, choices: number): Verdict {
	if (model.alternatives.length !== choices) return { status: "failed", reason: "the model did not give two readings" };
	const bad = model.alternatives.map((alternative) => unusable(alternative.parts)).find((reason) => reason !== undefined);
	if (bad !== undefined) return { status: "failed", reason: bad };
	return {
		status: "ask",
		labels: model.alternatives.map((alternative) => alternative.label),
		readings: model.alternatives.map((alternative) => alternative.parts.map(partOf)),
	};
}

/** Decides what a message is, from code's drafts and the model's reading. `choices` is how many readings a question offers. */
export function judge(drafts: readonly DraftWeight[], model: ModelReading, choices: number): Verdict {
	return model.sure ? split(drafts, model) : ask(model, choices);
}
