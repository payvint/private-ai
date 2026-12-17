/**
 * The output the local model returns when it checks a reading (architecture, section 4). It is given to ollama as the
 * schema of its reply, so the reply always parses; the gateway checks it again against the same schema.
 */
import { arr, bool, num, obj, oneOf, opt, str } from "@earendil-works/pi-schema";

/** The kinds a message part can have. A fixed list, so code can check what the model returns. */
export const KINDS = ["weight", "food", "training", "training plan", "question or request", "feedback"] as const;
export type Kind = (typeof KINDS)[number];

export const UNITS = ["kg", "lb"] as const;
export type Unit = (typeof UNITS)[number];

/** One part of a message, as the model reads it. `fromDraft` says the part is one code read, and the model agrees. */
export const PART = obj({
	kind: oneOf(KINDS),
	text: str(),
	value: opt(num()),
	unit: opt(oneOf(UNITS)),
	fromDraft: bool(),
});

/**
 * The model's whole reading. `sure` is true when every part is clear. When it is not, `alternatives` holds the two
 * likeliest readings, each with a label that becomes a button, and `parts` is left empty.
 */
export const READING = obj({
	sure: bool(),
	parts: arr(PART),
	alternatives: arr(obj({ label: str(), parts: arr(PART) })),
});

/** The verdicts of the body-weight check: the number is the person's own weight, is some other weight, or the check is not sure. */
export const CHECK_VERDICTS = ["body", "not body", "unsure"] as const;
export type CheckVerdict = (typeof CHECK_VERDICTS)[number];

/** The model's answer to the body-weight check. */
export const BODY_CHECK = obj({ verdict: oneOf(CHECK_VERDICTS) });

export interface BodyCheck {
	verdict: CheckVerdict;
}

export interface ModelPart {
	kind: Kind;
	text: string;
	value?: number;
	unit?: Unit;
	fromDraft: boolean;
}

export interface ModelReading {
	sure: boolean;
	parts: ModelPart[];
	alternatives: { label: string; parts: ModelPart[] }[];
}
