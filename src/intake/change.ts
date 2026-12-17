/**
 * Code's check of the change a model reads in a follow-up to a weight (ticket 43). A replacement needs a value above zero and a unit,
 * and the value must be a number the follow-up itself writes: the model cannot invent one. A removal needs a reply to the weight:
 * a message only sent soon after it (rule 5, a recent log) may be about something else, so it never removes. A change that fails the check is
 * none. This file is pure.
 */
import { kgOf } from "../workflows/weight.ts";
import { numbersIn } from "../workflows/reply.ts";
import type { ModelChange } from "./change-schema.ts";

/** A checked change: the weight is replaced with `kg`, removed, or left as it is. */
export type Change = { change: "replace"; kg: number } | { change: "remove" } | { change: "none" };

const NONE: Change = { change: "none" };

/**
 * The checked change for a follow-up. `model` is undefined when the model gave no reading, which is no change. `canRemove` is true
 * only for a reply to the weight.
 */
export function checkChange(model: ModelChange | undefined, text: string, canRemove: boolean): Change {
	if (model?.change === "remove") return canRemove ? { change: "remove" } : NONE;
	if (model?.change !== "replace") return NONE;
	const { value, unit } = model;
	if (value === undefined || unit === undefined || !(value > 0)) return NONE;
	if (!numbersIn(text).includes(value)) return NONE;
	return { change: "replace", kg: kgOf(value, unit) };
}
