/**
 * The output the local model returns when it reads a message about your weight (ticket 50): a list of actions on your weights, each
 * with the words it is based on. The gateway checks it against this schema; code checks each action again (workflows/weight/check.ts).
 * A number the model leaves out can arrive as 0, so code treats a value of 0 or below as no value. `sure` is the model's own
 * word on whether it is certain: when it is not, code asks the person before anything is saved (workflows/weight/check.ts).
 */
import { arr, bool, num, obj, oneOf, opt, str } from "@earendil-works/pi-schema";

export const WEIGHT_ACTIONS = obj({
	actions: arr(
		obj({
			action: oneOf(["log", "change", "remove", "none"] as const),
			record: opt(num()),
			value: opt(num()),
			unit: opt(oneOf(["kg", "lb"] as const)),
			day: opt(str()),
			quote: str(),
			sure: bool(),
		}),
	),
});

/** One action as the model gives it, before code checks it. */
export interface ModelAction {
	action: "log" | "change" | "remove" | "none";
	record?: number;
	value?: number;
	unit?: "kg" | "lb";
	/** The words from your message that say when the weight was measured, copied exactly, such as "yesterday" or "on Monday". Absent means the message's time. */
	day?: string;
	quote: string;
	sure: boolean;
}

/** The model's whole reply. */
export interface ModelActions {
	actions: ModelAction[];
}
