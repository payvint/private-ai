/**
 * Code's decision after the local model's check (architecture, section 4). The verdict carries the model's values, and code's
 * drafts are compared with them: where the model overrules code, the overrule is returned, so it can be logged. Where the
 * model is not sure, the decision is a question with the two readings as buttons. When code is sure which weight is the person's,
 * code's reading of the weights wins. This file is pure.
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
	| { status: "two weights"; weights: Part[]; rest: Part[]; overrules: Overrule[] }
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

/** A question's reading holds one weight at most: its button would store every weight it names, so two are not guessed at. */
function tooManyWeights(parts: readonly ModelPart[]): string | undefined {
	return parts.filter((part) => part.kind === "weight").length > 1 ? "more than one weight" : undefined;
}

/** A draft weight as a part, with code's own value and unit. */
function draftPart(draft: DraftWeight): Part {
	return { kind: "weight", text: draft.text, value: draft.value, unit: draft.unit };
}

/** The model can read one weight twice, once from code's draft and once from its own words. The same value and unit is one weight. */
function merged(parts: ModelPart[]): ModelPart[] {
	const seen = new Set<string>();
	return parts.filter((part) => {
		if (part.kind !== "weight") return true;
		const key = `${part.value}|${part.unit}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * A weight of zero or below has no value. The schema check coerces a model's output, so an empty string arrives as 0 and true
 * as 1. A 0 must not reach a question whose button would store it.
 */
function withoutZero(part: ModelPart): ModelPart {
	return part.kind === "weight" && part.value !== undefined && part.value <= 0 ? { ...part, value: undefined } : part;
}

/**
 * A weight the model left without a value (or gave as zero) takes the one weight code read, when code read exactly one: the
 * value is code's, never a guess. A weight with code's value and no unit takes code's unit. Then a weight read twice is kept once.
 */
function withCodesNumbers(parts: readonly ModelPart[], drafts: readonly DraftWeight[]): ModelPart[] {
	const draft = drafts.length === 1 ? drafts[0] : undefined;
	const given = parts.map(withoutZero);
	if (draft === undefined) return merged(given);
	return merged(given.map((part) => {
		if (part.kind !== "weight") return part;
		if (part.value === undefined) return { ...part, value: draft.value, unit: part.unit ?? draft.unit };
		if (part.unit === undefined && part.value === draft.value) return { ...part, unit: draft.unit };
		return part;
	}));
}

/**
 * A weight code read that the model kept as no weight is not dropped: each becomes a weight part, so it is checked and asked about.
 * A model weight with another value still wins, as the overrule shows. Two weights are not guessed at: the verdict asks which one
 * is the body weight. Three or more fail.
 */
function split(drafts: readonly DraftWeight[], model: ModelReading): Verdict {
	const parts = withCodesNumbers(model.parts, drafts);
	const reason = unusable(parts);
	if (reason !== undefined) return { status: "failed", reason };
	// Nothing read and no weight in code's draft: a request code cannot answer. It is said so, and nothing is logged.
	if (parts.length === 0 && drafts.length === 0) return { status: "split", parts: [{ kind: "question or request", text: "" }], overrules: [] };
	const hasWeight = parts.some((part) => part.kind === "weight");
	const kept: Part[] = hasWeight ? parts.map(partOf) : [...parts.map(partOf), ...drafts.map(draftPart)];
	const weights = kept.filter((part) => part.kind === "weight");
	const rest = kept.filter((part) => part.kind !== "weight");
	const found = overrules(drafts, parts);
	if (weights.length > 2) return { status: "failed", reason: "more than two weights" };
	if (weights.length === 2) return { status: "two weights", weights, rest, overrules: found };
	return { status: "split", parts: kept, overrules: found };
}

/** Two readings to choose from. A reading with no parts cannot be chosen, so it fails the whole reading. */
function ask(drafts: readonly DraftWeight[], model: ModelReading, choices: number): Verdict {
	if (model.alternatives.length !== choices) return { status: "failed", reason: "the model did not give two readings" };
	const readings = model.alternatives.map((alternative) => withCodesNumbers(alternative.parts, drafts));
	if (readings.some((parts) => parts.length === 0)) return { status: "failed", reason: "a reading has no parts" };
	const bad = readings.map((parts) => unusable(parts) ?? tooManyWeights(parts)).find((reason) => reason !== undefined);
	if (bad !== undefined) return { status: "failed", reason: bad };
	return {
		status: "ask",
		labels: model.alternatives.map((alternative) => alternative.label),
		readings: readings.map((parts) => parts.map(partOf)),
	};
}

/**
 * Code is sure which weight is yours when it scores exactly one draft as a candidate and at least one other weight as not a
 * candidate. The split then holds that one weight, with code's value and unit, and no other weight. A sure model keeps its
 * other parts; an unsure one gives only the weight. The overrules are still computed against the model's parts.
 */
function codesWeight(draft: DraftWeight, model: ModelReading): Verdict {
	const kept = model.sure ? model.parts.filter((part) => part.kind !== "weight").map(partOf) : [];
	return { status: "split", parts: [...kept, draftPart(draft)], overrules: overrules([draft], model.parts) };
}

/**
 * Decides what a message is, from code's drafts and the model's reading. `choices` is how many readings a question offers.
 * `others` are the weights code scored as not the person's own. When code is sure about one candidate, see `codesWeight`.
 */
export function judge(drafts: readonly DraftWeight[], model: ModelReading, choices: number, others: readonly DraftWeight[] = []): Verdict {
	const [only] = drafts;
	if (drafts.length === 1 && only !== undefined && others.length > 0) return codesWeight(only, model);
	return model.sure ? split(drafts, model) : ask(drafts, model, choices);
}
