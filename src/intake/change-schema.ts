/**
 * The output the local model returns when it reads a follow-up to a weight (ticket 43): replace the weight with a value, remove it,
 * or change nothing. The gateway checks it against this schema; code checks the value again (intake/change.ts).
 */
import { num, obj, oneOf, opt } from "@earendil-works/pi-schema";
import { UNITS, type Unit } from "./reading-schema.ts";

export const CHANGES = ["replace", "remove", "none"] as const;
export type ChangeKind = (typeof CHANGES)[number];

export const CHANGE = obj({
	change: oneOf(CHANGES),
	value: opt(num()),
	unit: opt(oneOf(UNITS)),
});

/** The model's reading of a follow-up, before code checks it. */
export interface ModelChange {
	change: ChangeKind;
	value?: number;
	unit?: Unit;
}
