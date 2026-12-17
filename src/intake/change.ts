/**
 * Code's check of the change a model reads in a follow-up to a weight (ticket 43). A replacement needs a value above zero, and the
 * value must be a number the follow-up itself writes: the model cannot invent one. Its unit is the unit the follow-up writes; with no
 * unit word, code picks the unit that puts the value nearest the current weight. A removal needs a reply to the weight: a message only
 * sent soon after it (rule 5, a recent log) may be about something else, so it never removes. A change that fails the check is none,
 * and says why. This file is pure.
 */
import { kgOf } from "../workflows/weight.ts";
import { numbersIn } from "../workflows/reply.ts";
import type { WeightUnit } from "./draft.ts";
import { unitWritten } from "./draft.ts";
import type { ModelChange } from "./change-schema.ts";

/** Why a change is none. The op writes it in the log: `change.none.<why>`. `gone_not_reply` is decided by the op, before any reading. */
export type NoneWhy = "model_none" | "no_reading" | "remove_needs_reply" | "no_value" | "not_in_text" | "no_unit" | "gone_not_reply";

/** A checked change: the weight is replaced with `kg`, removed, or left as it is. */
export type Change = { change: "replace"; kg: number } | { change: "remove" } | { change: "none"; why: NoneWhy };

/**
 * The unit of a replacement: the unit the follow-up writes. With none written, the unit that puts `value` nearest `currentKg`; with no
 * current weight, undefined. The model's own unit is not used.
 */
function unitFor(value: number, text: string, currentKg: number | undefined): WeightUnit | undefined {
	const written = unitWritten(text);
	if (written !== undefined) return written;
	if (currentKg === undefined) return undefined;
	return Math.abs(value - currentKg) <= Math.abs(kgOf(value, "lb") - currentKg) ? "kg" : "lb";
}

/**
 * The checked change for a follow-up. `model` is undefined when the model gave no reading. `canRemove` is true only for a reply to the
 * weight. `currentKg` is the weight now, or undefined when it was removed.
 */
export function checkChange(model: ModelChange | undefined, text: string, canRemove: boolean, currentKg: number | undefined): Change {
	if (model === undefined) return { change: "none", why: "no_reading" };
	if (model.change === "none") return { change: "none", why: "model_none" };
	if (model.change === "remove") return canRemove ? { change: "remove" } : { change: "none", why: "remove_needs_reply" };
	const { value } = model;
	if (value === undefined || !(value > 0)) return { change: "none", why: "no_value" };
	if (!numbersIn(text).includes(value)) return { change: "none", why: "not_in_text" };
	const unit = unitFor(value, text, currentKg);
	if (unit === undefined) return { change: "none", why: "no_unit" };
	return { change: "replace", kg: kgOf(value, unit) };
}
