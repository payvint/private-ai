/**
 * The output the local model returns when it reads a message about training (ticket 17): a list of actions, each with the words it
 * quotes and whether it is sure. The gateway checks the reply against this schema; code checks each action again (training-check.ts).
 * A number the model leaves out can arrive as 0, so code treats a missing or zero value as no value.
 */
import { arr, bool, num, obj, oneOf, opt, str } from "@earendil-works/pi-schema";

export const TRAINING_ACTIONS = obj({
	actions: arr(
		obj({
			action: oneOf(["log", "change", "remove", "none"] as const),
			record: opt(num()),
			sport: opt(str()),
			exercise: opt(str()),
			reps: opt(arr(num())),
			sets: opt(num()),
			kg: opt(num()),
			distance: opt(num()),
			distanceUnit: opt(str()),
			time: opt(str()),
			hr: opt(num()),
			felt: opt(str()),
			field: opt(str()),
			value: opt(num()),
			day: opt(str()),
			quote: str(),
			sure: bool(),
		}),
	),
});

/** One action as the model gives it, before code checks it. `record` is the number of a training shown to the model (#1 is the newest). */
export interface TrainingModelAction {
	action: "log" | "change" | "remove" | "none";
	/** The number of a training shown to the model, for a change or a removal. */
	record?: number;
	/** A sport word, such as "run" or "ride", copied from the words. */
	sport?: string;
	/** The exercise's name, as written. */
	exercise?: string;
	/** The reps of each set, in order. */
	reps?: number[];
	/** How many sets, when the reps are one number for all of them. */
	sets?: number;
	/** The load in kilograms. */
	kg?: number;
	/** The distance as written, and its unit word (such as "km" or "miles"). */
	distance?: number;
	distanceUnit?: string;
	/** The time as written, such as "55 min", "1h30" or "25:30". */
	time?: string;
	/** The heart rate in beats per minute. */
	hr?: number;
	/** How it felt, in your words. */
	felt?: string;
	/** For a change: which value, one of reps, kg, distance, time, hr. */
	field?: string;
	/** For a change: the new value. */
	value?: number;
	/** The words from your message that say which day it was, copied exactly, such as "yesterday". */
	day?: string;
	quote: string;
	sure: boolean;
}

/** The model's whole reply about the actions. */
export interface TrainingModelActions {
	actions: TrainingModelAction[];
}
