/**
 * Code's check of each action the local model reads from a message about your food (ticket 16, round 2a). An action is checked against
 * the words you wrote: its quote must be in your message or its words, and the food and any amount must be written in the quote. A
 * meal or an item named by the model must be one shown to it. A day, in your words, gives a log its time, and a day code cannot read
 * (or one in the future, or too old) marks the log as a bad day. An action the model is not sure of is unsure, so the next step asks
 * you before anything is stored. The result is a log, an add, a change, a remove, or a none with its reason. This file is pure.
 */
import { CONFIG } from "../config.ts";
import { localDay } from "../core/day.ts";
import { dayOf, dayWordsOf, instantAt } from "../core/past-day.ts";
import { numbersIn } from "../workflows/reply.ts";
import { foodHints } from "./food-hints.ts";
import type { FoodModelAction } from "./food-schema.ts";

/** Why an action is none: the model said so, or a check failed. The op writes it in the log: `food.none.<why>`. */
export type FoodNoneWhy =
	| "model_none"
	| "no_reading"
	| "quote_not_yours"
	| "no_food"
	| "food_not_in_quote"
	| "amount_not_yours"
	| "no_amount"
	| "no_meal"
	| "no_item"
	| "two_meals"
	| "two_days"
	| "day_not_yours";

/** One item of a meal shown to the model: its food, its grams and the words it was eaten as. */
export interface ShownItem {
	foodId: number;
	grams: number;
	words: string;
}

/** A meal shown to the model: the task that stored it, when it was eaten, and its items by number. */
export interface ShownMeal {
	task: string;
	at: string;
	items: Record<number, ShownItem>;
}

/** What the facts give code: your message and its words, the meals shown (by number), and when and where the message was sent. */
export interface FoodFacts {
	/** Your whole message: a quote may come from it. */
	message: string;
	/** The part's words: the words about your food. */
	words: string;
	meals: Record<number, ShownMeal>;
	/** When you sent the message, as an ISO string. */
	sentAt: string;
	/** The zone a day is counted in (undefined = the Mac's). */
	zone: string | undefined;
}

/** A checked action: a log of a new meal, an add to a shown meal, a change of a shown item, a removal, or a none. */
export type FoodChecked =
	| { do: "none"; why: FoodNoneWhy }
	| { do: "log"; food: string; quote: string; amount?: number; unit?: string; state?: string; words: string; at?: string; unsure: boolean; badDay: boolean; day?: string }
	| { do: "add"; meal: number; food: string; quote: string; amount?: number; unit?: string; state?: string; words: string; unsure: boolean }
	| { do: "change"; meal: number; item: number; amount: number; unit?: string; words: string; unsure: boolean }
	| { do: "remove"; meal: number; item?: number; unsure: boolean };

/** The units that need an amount: a food with no amount cannot be weighed or measured. */
const NEEDS_AMOUNT = ["g", "kg", "ml", "l"];

type Stop = { do: "none"; why: FoodNoneWhy };

/** Whitespace collapsed and lower-cased, so a quote matches the words it was copied from. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when the text is in your whole message or in the part's words. An empty text is in neither. */
function isYours(text: string, facts: FoodFacts): boolean {
	const wanted = normal(text);
	return wanted !== "" && [facts.message, facts.words].some((source) => normal(source).includes(wanted));
}

/** The unit when config knows it, else undefined: a unit word the config does not know is dropped. */
function unitOf(unit: string | undefined): string | undefined {
	return unit !== undefined && Object.hasOwn(CONFIG.food.units, unit) ? unit : undefined;
}

/** A number the model wrote with float noise (0.5000000000000001) is the number in the words: 6 decimals is enough. An amount that is not above zero (0, negative, not a number) is no amount. */
function cleanAmount(amount: number | undefined): number | undefined {
	if (amount === undefined) return undefined;
	const rounded = Number(amount.toFixed(6));
	return rounded > 0 ? rounded : undefined;
}

/** The amounts written in a quote: digits ("2", "1.5"), and the number words and fractions code reads ("two eggs", "half a", "1/2 cup"). */
function writtenAmounts(quote: string): number[] {
	return [...numbersIn(quote), ...foodHints(quote).map((hint) => hint.amount)];
}

/**
 * The amount and unit of a log or an add, checked against the quote. An amount that is written is kept. An amount the quote has no
 * number for was made up: it is dropped with a unit that needs it, so code weighs the food by its usual portion. An amount that differs
 * from the numbers the quote does have is a misreading: the item stops.
 */
function amountOf(action: FoodModelAction, unit: string | undefined): Stop | { amount?: number; unit?: string } {
	const amount = cleanAmount(action.amount);
	if (amount === undefined) return NEEDS_AMOUNT.includes(unit ?? "") ? { do: "none", why: "no_amount" } : unitAlone(unit);
	const written = writtenAmounts(action.quote);
	if (written.includes(amount)) return { amount, ...(unit === undefined ? {} : { unit }) };
	return written.length > 0 ? { do: "none", why: "amount_not_yours" } : unitAlone(unit);
}

/** The unit, kept only when it can stand without an amount: grams or millilitres with no number say nothing. */
function unitAlone(unit: string | undefined): { unit?: string } {
	return unit === undefined || NEEDS_AMOUNT.includes(unit) ? {} : { unit };
}

/** The food, its amount, its unit and its state, from a log or an add: or the none that stops it. */
function itemOf(action: FoodModelAction, unit: string | undefined): Stop | { food: string; quote: string; words: string; amount?: number; unit?: string; state?: string } {
	const food = action.food?.trim() ?? "";
	if (food === "") return { do: "none", why: "no_food" };
	if (!normal(action.quote).includes(normal(food))) return { do: "none", why: "food_not_in_quote" };
	const measured = amountOf(action, unit);
	if ("do" in measured) return measured;
	const state = action.state?.trim();
	return { food, quote: action.quote, words: food, ...measured, ...(state === undefined || state === "" ? {} : { state }) };
}

/** The time a log's day gives it: undefined for the message's own day, a bad day (with its day words), or the day's time. A day that is not in your words stops. */
function dayOfLog(action: FoodModelAction, facts: FoodFacts): Stop | { at?: string; badDay: boolean; day?: string } {
	const words = dayWordsOf(action.day ?? "");
	if (words === "") return { badDay: false };
	if (!isYours(words, facts)) return { do: "none", why: "day_not_yours" };
	const day = dayOf(words, facts.sentAt, facts.zone);
	if ("why" in day) return { badDay: true, day: words };
	if (day.day === localDay(facts.sentAt, facts.zone)) return { badDay: false };
	return { badDay: false, at: instantAt(day.day, CONFIG.weight.pastTime, facts.zone) };
}

/** A log: a new meal with its food, checked, and its day. */
function logOf(action: FoodModelAction, facts: FoodFacts): FoodChecked {
	const unit = unitOf(action.unit);
	const item = itemOf(action, unit);
	if ("do" in item) return item;
	const day = dayOfLog(action, facts);
	if ("do" in day) return day;
	return { do: "log", ...item, ...(day.at === undefined ? {} : { at: day.at }), unsure: action.sure === false, badDay: day.badDay, ...(day.day === undefined ? {} : { day: day.day }) };
}

/** An add: a food added to a shown meal. */
function addOf(action: FoodModelAction, facts: FoodFacts): FoodChecked {
	const unit = unitOf(action.unit);
	const item = itemOf(action, unit);
	if ("do" in item) return item;
	if (action.meal === undefined || facts.meals[action.meal] === undefined) return { do: "none", why: "no_meal" };
	return { do: "add", meal: action.meal, ...item, unsure: action.sure === false };
}

/** A change of a shown item: its amount must be written in the quote. */
function changeOf(action: FoodModelAction, facts: FoodFacts): FoodChecked {
	const meal = action.meal === undefined ? undefined : facts.meals[action.meal];
	if (action.meal === undefined || meal === undefined) return { do: "none", why: "no_meal" };
	if (action.item === undefined || meal.items[action.item] === undefined) return { do: "none", why: "no_item" };
	const amount = cleanAmount(action.amount);
	if (amount === undefined || !writtenAmounts(action.quote).includes(amount)) return { do: "none", why: "amount_not_yours" };
	const unit = unitOf(action.unit);
	return {
		do: "change",
		meal: action.meal,
		item: action.item,
		amount,
		...(unit === undefined ? {} : { unit }),
		words: action.quote,
		unsure: action.sure === false,
	};
}

/** A removal of a shown meal, or of one shown item of it. */
function removeOf(action: FoodModelAction, facts: FoodFacts): FoodChecked {
	const meal = action.meal === undefined ? undefined : facts.meals[action.meal];
	if (action.meal === undefined || meal === undefined) return { do: "none", why: "no_meal" };
	if (action.item !== undefined && meal.items[action.item] === undefined) return { do: "none", why: "no_item" };
	return { do: "remove", meal: action.meal, ...(action.item === undefined ? {} : { item: action.item }), unsure: action.sure === false };
}

/** Checks one action on its own: the none, the quote, and then the checks of its kind. */
function checkOne(action: FoodModelAction, facts: FoodFacts): FoodChecked {
	if (action.action === "none") return { do: "none", why: "model_none" };
	if (!isYours(action.quote, facts)) return { do: "none", why: "quote_not_yours" };
	if (action.action === "log") return logOf(action, facts);
	if (action.action === "add") return addOf(action, facts);
	if (action.action === "change") return changeOf(action, facts);
	return removeOf(action, facts);
}

/** The day group of a log: its time, or "now" for the message's own day, or "bad" for a day code cannot read. */
function dayGroupOf(item: Extract<FoodChecked, { do: "log" }>): string {
	if (item.badDay) return "bad";
	return item.at ?? "now";
}

/**
 * Checks every action of the model, in order. Two rules come after the single checks: an add to a meal other than the first add's meal
 * is none (two_meals), and a log on a day other than the first log's day is none (two_days). One message is one meal, so a second
 * meal from it is more likely a misreading than a second meal.
 */
export function checkFoodActions(actions: readonly FoodModelAction[], facts: FoodFacts): FoodChecked[] {
	let addMeal: number | undefined;
	let logDay: string | undefined;
	return actions.map((action): FoodChecked => {
		const item = checkOne(action, facts);
		if (item.do === "add") {
			if (addMeal === undefined) addMeal = item.meal;
			else if (item.meal !== addMeal) return { do: "none", why: "two_meals" };
		}
		if (item.do === "log") {
			const group = dayGroupOf(item);
			if (logDay === undefined) logDay = group;
			else if (group !== logDay) return { do: "none", why: "two_days" };
		}
		return item;
	});
}
