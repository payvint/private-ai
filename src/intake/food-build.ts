/**
 * The writes a food message makes (ticket 16, round 2a), built in code from the checked actions, the foods code found, and the meals
 * shown. Each write is self-contained (its items, grams and times), so a question can hold it as pending and the answer can write it
 * later. One message makes at most one meal write: logs make a new meal; otherwise the adds and edits fold into one meal. A grams value
 * outside the plausible range drops its item. This file is pure.
 */
import { CONFIG } from "../config.ts";
import type { MealItem } from "../store/meals.ts";
import type { FoodChecked } from "./food-check.ts";
import { type Grams, gramsOf, type Portion } from "./food-grams.ts";
import { itemValues, type Per100g } from "./food-sum.ts";

/** A food code found for an item: its ID, name, values per 100 g and portions. */
export interface FoundFood {
	foodId: number;
	name: string;
	per100g: Per100g;
	portions: Portion[];
}

/** The match of one checked item: the food found, or that none was. Null for an action that needs no food. */
export type Match = FoundFood | { notFound: true } | null;

/** A meal shown to the model, with its items in full (so an edit needs no read of the store). */
export interface FullMeal {
	task: string;
	at: string;
	items: Record<number, MealItem>;
}

/** One write, self-contained: a new meal, or the edited items of a meal (null items: the meal is removed). */
export type Write =
	| { do: "log"; at: string; items: MealItem[] }
	| {
			do: "edit";
			kind: "updated" | "removedItem" | "removedMeal";
			mealTask: string;
			at: string;
			items: MealItem[] | null;
			changed: MealItem[];
			removed: string[];
			defaults: Array<{ foodId: number; grams: number }>;
	  };

/** The question a write needs before it is made: a day that is not clear, a write the model is unsure of, or items not found. */
export type Question = { kind: "day"; words: string } | { kind: "confirm"; items: string[] } | { kind: "not_found"; missing: string[] };

/** What the build gives: the writes (pending when a question is asked), the question, and the items not found. */
export interface FoodBuild {
	writes: Write[];
	question: Question | null;
	notFound: string[];
	allNotFound: boolean;
}

/** What the build needs: the checked actions, the matches (by action index), the meals shown, and the database's values. */
export interface BuildInput {
	checked: readonly FoodChecked[];
	matches: readonly Match[];
	shown: Readonly<Record<number, FullMeal>>;
	sentAt: string;
	defaultOf: (foodId: number) => number | undefined;
	/** The values and portions of a food by its ID, for a change of grams. Undefined when the database has no such food. */
	foodOf: (foodId: number) => { per100g: Per100g; portions: Portion[] } | undefined;
}

/** The grams are in the plausible range from config. */
function inRange(grams: Grams): boolean {
	const [low, high] = CONFIG.food.reader.plausibleGrams;
	return grams.grams >= (low ?? 0) && grams.grams <= (high ?? 0);
}

/** A new item from a checked log or add and the food found for it: its grams, its range and its values. Undefined when out of range. */
function itemOf(words: string, amount: number | undefined, unit: string | undefined, found: FoundFood, defaultOf: BuildInput["defaultOf"]): MealItem | undefined {
	const grams = gramsOf({ amount, unit }, found.portions, defaultOf(found.foodId));
	if (!inRange(grams)) return undefined;
	const values = itemValues(found.per100g, grams.grams);
	return { foodId: found.foodId, name: found.name, words, grams: grams.grams, lowGrams: grams.low, highGrams: grams.high, ...values };
}

/** A changed item: the same food with new grams, its values scaled from the old item's, or undefined when the grams are out of range. */
function changedItem(old: MealItem, amount: number, unit: string | undefined, input: BuildInput): { item: MealItem; grams: number } | undefined {
	const food = input.foodOf(old.foodId);
	const grams = gramsOf({ amount, unit }, food?.portions ?? [], input.defaultOf(old.foodId));
	if (!inRange(grams)) return undefined;
	const scale = (value: number | null) => (value === null ? null : (value / old.grams) * grams.grams);
	const item: MealItem = {
		...old,
		grams: grams.grams,
		lowGrams: grams.low,
		highGrams: grams.high,
		kcal: scale(old.kcal),
		protein: scale(old.protein),
		fat: scale(old.fat),
		carbs: scale(old.carbs),
	};
	return { item, grams: grams.grams };
}

/** A match read as found, or as not found. */
type Found = { found: FoundFood } | { notFound: true };

/** The match of a checked item, read as found or not found. */
function foundOf(match: Match | undefined): Found {
	return match === null || match === undefined || "notFound" in match ? { notFound: true } : { found: match };
}

/** What the logs of a message make: the items, the items not found, and the day and the unsure flag of the write. */
interface Logs {
	items: MealItem[];
	notFound: string[];
	unsure: boolean;
	badDay?: string;
	at?: string;
	wanted: number;
}

/** Adds one checked log to the logs: its item when its food was found and its grams are in range. */
function addLog(logs: Logs, item: Extract<FoodChecked, { do: "log" }>, match: Match | undefined, input: BuildInput): void {
	logs.wanted += 1;
	const result = foundOf(match);
	if ("notFound" in result) {
		logs.notFound.push(item.words);
		return;
	}
	if (item.unsure) logs.unsure = true;
	if (item.badDay) logs.badDay ??= item.day ?? item.words;
	const built = itemOf(item.words, item.amount, item.unit, result.found, input.defaultOf);
	if (built === undefined) return;
	logs.at ??= item.at;
	logs.items.push(built);
}

/** The items the checked logs make, and the items not found, in order. */
function logsOf(input: BuildInput): Logs {
	const logs: Logs = { items: [], notFound: [], unsure: false, wanted: 0 };
	input.checked.forEach((item, index) => {
		if (item.do === "log") addLog(logs, item, input.matches[index], input);
	});
	return logs;
}

/** The checked adds: the items they make, the meal they name, and how many items were not found. */
interface Adds {
	meal: number | undefined;
	items: MealItem[];
	notFound: string[];
	unsure: boolean;
	wanted: number;
}

/** Adds one checked add to the adds. The meal is the first add's meal. */
function addAdd(adds: Adds, item: Extract<FoodChecked, { do: "add" }>, match: Match | undefined, input: BuildInput): void {
	adds.wanted += 1;
	adds.meal ??= item.meal;
	if (item.unsure) adds.unsure = true;
	const result = foundOf(match);
	if ("notFound" in result) {
		adds.notFound.push(item.words);
		return;
	}
	const built = itemOf(item.words, item.amount, item.unit, result.found, input.defaultOf);
	if (built !== undefined) adds.items.push(built);
}

/** The checked adds of a message, as one set. */
function addsOf(input: BuildInput): Adds {
	const adds: Adds = { meal: undefined, items: [], notFound: [], unsure: false, wanted: 0 };
	input.checked.forEach((item, index) => {
		if (item.do === "add") addAdd(adds, item, input.matches[index], input);
	});
	return adds;
}

/** The meal's working copy: its items by number, the next number, and what the edits did. */
interface Working {
	items: Map<number, MealItem>;
	next: number;
	changed: MealItem[];
	removed: string[];
	defaults: Array<{ foodId: number; grams: number }>;
	updated: boolean;
	removedMeal: boolean;
	unsure: boolean;
}

/** The working copy of a shown meal, with the adds already in it. */
function workingOf(meal: FullMeal, adds: readonly MealItem[]): Working {
	const numbers = Object.keys(meal.items).map(Number);
	const working: Working = {
		items: new Map(Object.entries(meal.items).map(([key, value]) => [Number(key), value] as const)),
		next: Math.max(0, ...numbers) + 1,
		changed: [],
		removed: [],
		defaults: [],
		updated: false,
		removedMeal: false,
		unsure: false,
	};
	for (const item of adds) {
		working.items.set(working.next++, item);
		working.changed.push(item);
		working.updated = true;
	}
	return working;
}

/** Applies one change to the working copy. A change of an item that is gone, or out of range, changes nothing. */
function applyChange(working: Working, item: Extract<FoodChecked, { do: "change" }>, input: BuildInput): void {
	const old = working.items.get(item.item);
	const next = old === undefined ? undefined : changedItem(old, item.amount, item.unit, input);
	working.unsure ||= item.unsure;
	if (next === undefined) return;
	working.items.set(item.item, next.item);
	working.changed.push(next.item);
	working.defaults.push({ foodId: next.item.foodId, grams: next.grams });
	working.updated = true;
}

/** Applies one removal to the working copy: of one item, or of the meal. */
function applyRemove(working: Working, item: Extract<FoodChecked, { do: "remove" }>): void {
	working.unsure ||= item.unsure;
	if (item.item === undefined) {
		working.removedMeal = true;
		return;
	}
	const old = working.items.get(item.item);
	if (old === undefined) return;
	working.items.delete(item.item);
	working.removed.push(old.words);
}

/** Applies each change and removal of the meal, in order. A removal of the meal stops the rest. */
function applyEdits(working: Working, input: BuildInput, target: number): void {
	for (const item of input.checked) {
		if (item.do === "change" && item.meal === target) applyChange(working, item, input);
		else if (item.do === "remove" && item.meal === target && !working.removedMeal) applyRemove(working, item);
	}
}

/** The kind of the edit: the meal removed, the meal updated, or items removed. */
function kindOf(working: Working): Extract<Write, { do: "edit" }>["kind"] {
	if (working.removedMeal) return "removedMeal";
	return working.updated ? "updated" : "removedItem";
}

/** The write of the edits to one meal, with whether any of them is unsure. Undefined when the edits change nothing. */
function editOf(input: BuildInput, target: number | undefined, adds: MealItem[]): { write: Write; unsure: boolean } | undefined {
	const meal = target === undefined ? undefined : input.shown[target];
	if (target === undefined || meal === undefined) return undefined;
	const working = workingOf(meal, adds);
	applyEdits(working, input, target);
	if (working.changed.length === 0 && working.removed.length === 0 && !working.removedMeal) return undefined;
	const left = [...working.items.values()];
	const items = working.removedMeal || left.length === 0 ? null : left;
	const write: Write = { do: "edit", kind: kindOf(working), mealTask: meal.task, at: meal.at, items, changed: working.changed, removed: working.removed, defaults: working.defaults };
	return { write, unsure: working.unsure };
}

/** The meal the edits are about: the add's meal, else the first change's or removal's. Undefined when there is none. */
function editTarget(input: BuildInput, addMeal: number | undefined): number | undefined {
	if (addMeal !== undefined) return addMeal;
	const first = input.checked.find((item) => item.do === "change" || item.do === "remove");
	return first !== undefined && (first.do === "change" || first.do === "remove") ? first.meal : undefined;
}

/** The question a set of writes needs, or null when none: a bad day first, then an unsure write, then items not found beside found ones. */
function questionOf(writes: readonly Write[], day: string | undefined, unsure: boolean, notFound: string[]): Question | null {
	if (writes.length === 0) return null;
	if (day !== undefined) return { kind: "day", words: day };
	if (unsure) return { kind: "confirm", items: writes.flatMap((write) => (write.do === "log" ? write.items : write.changed)).map(itemText) };
	return notFound.length > 0 ? { kind: "not_found", missing: notFound } : null;
}

/** An item as the question shows it: its words and its grams, such as "2 eggs (88 g)". */
function itemText(item: MealItem): string {
	return `${item.words} (${Math.round(item.grams)} g)`;
}

/**
 * Builds the writes of a food message. A log makes the meal, and wins over the edits (which are dropped: one meal write per message).
 * Without a log, the adds and the edits fold into one meal. A write is held back by a question: a bad day, an unsure write, or items
 * not found beside found ones. The writes are always returned, so the question can hold them as pending.
 */
export function buildFoodWrites(input: BuildInput): FoodBuild {
	const logs = logsOf(input);
	const adds = addsOf(input);
	const notFound = [...logs.notFound, ...adds.notFound];
	const wanted = logs.wanted + adds.wanted;
	const allNotFound = wanted > 0 && notFound.length === wanted;
	if (logs.items.length > 0) {
		const writes: Write[] = [{ do: "log", at: logs.at ?? input.sentAt, items: logs.items }];
		return { writes, question: questionOf(writes, logs.badDay, logs.unsure, notFound), notFound, allNotFound };
	}
	const edit = editOf(input, editTarget(input, adds.meal), adds.items);
	if (edit === undefined) return { writes: [], question: null, notFound, allNotFound };
	const unsure = edit.unsure || adds.unsure;
	const writes: Write[] = [edit.write];
	return { writes, question: questionOf(writes, undefined, unsure, notFound), notFound, allNotFound };
}
