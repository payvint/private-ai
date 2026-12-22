/**
 * The output the local model returns when it reads a message about food (ticket 16, round 2a): a list of actions on your meals, and
 * the food reader's choice of a food for each item the match could not decide. The gateway checks them against these schemas;
 * code checks each action again (workflows/food/check.ts, and the match in workflows/food/match.ts). A number the model leaves out can
 * arrive as 0, so code treats a missing or zero value as no value. `sure` is the model's word on whether it is certain.
 */
import { arr, bool, num, obj, oneOf, opt, str } from "@earendil-works/pi-schema";

export const FOOD_ACTIONS = obj({
	actions: arr(
		obj({
			action: oneOf(["log", "add", "change", "remove", "none"] as const),
			meal: opt(num()),
			item: opt(num()),
			food: opt(str()),
			amount: opt(num()),
			unit: opt(str()),
			state: opt(str()),
			day: opt(str()),
			quote: str(),
			sure: bool(),
		}),
	),
});

/** One action as the model gives it, before code checks it. */
export interface FoodModelAction {
	action: "log" | "add" | "change" | "remove" | "none";
	/** The number of a meal shown to the model (#1 is the newest). */
	meal?: number;
	/** The number of an item in that meal. */
	item?: number;
	/** The food, as a name for the food list, such as "egg" or "white bread". Copied from the words. */
	food?: string;
	amount?: number;
	/** A unit word, such as "g", "slice" or "cup"; code keeps only the units it knows. */
	unit?: string;
	/** A cooking state, such as "toasted" or "boiled". */
	state?: string;
	/** The words from your message that say which day the meal was eaten, copied exactly, such as "yesterday". */
	day?: string;
	quote: string;
	sure: boolean;
}

/** The model's whole reply about the actions. */
export interface FoodModelActions {
	actions: FoodModelAction[];
}

export const FOOD_MATCH = obj({
	choices: arr(obj({ item: num(), choice: num() })),
});

/** The model's whole reply about the matches: one choice per item it was asked about. 0 means none of the candidates fits. */
export interface FoodModelMatch {
	choices: Array<{ item: number; choice: number }>;
}
