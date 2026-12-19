/**
 * The meals you logged, and your default grams for each food (ticket 16). A meal carries the task that stored it, so a step that
 * runs again does not store it twice. A correction never edits a meal: the task that makes it is written as the old meal's
 * replacement (superseded_by), and the day's totals read only meals nobody superseded, as weights do (ticket 43).
 */
import type { DatabaseSync } from "node:sqlite";
import { number, type Row, text } from "./rows.ts";

/** One item of a meal: the food, the words you wrote, its grams with their range, and its nutrients for those grams. */
export interface MealItem {
	foodId: number;
	name: string;
	words: string;
	grams: number;
	lowGrams: number;
	highGrams: number;
	kcal: number | null;
	protein: number | null;
	fat: number | null;
	carbs: number | null;
}

/** A meal as stored: when you ate it, its items, and the task that replaced it when there is one. */
export interface StoredMeal {
	at: string;
	items: MealItem[];
	supersededBy?: string;
}

/** A current meal, with the task that stored it. */
export interface CurrentMeal {
	task: string;
	at: string;
	items: MealItem[];
}

function nullable(row: Row, column: string): number | null {
	return row[column] === null ? null : number(row, column);
}

/** The items of a meal, in their number order. */
function itemsOf(db: DatabaseSync, mealId: number): MealItem[] {
	return db
		.prepare(
			"SELECT food_id, name, words, grams, low_grams, high_grams, kcal, protein, fat, carbs FROM meal_items WHERE meal_id = ? ORDER BY n",
		)
		.all(mealId)
		.map((row) => ({
			foodId: number(row, "food_id"),
			name: text(row, "name"),
			words: text(row, "words"),
			grams: number(row, "grams"),
			lowGrams: number(row, "low_grams"),
			highGrams: number(row, "high_grams"),
			kcal: nullable(row, "kcal"),
			protein: nullable(row, "protein"),
			fat: nullable(row, "fat"),
			carbs: nullable(row, "carbs"),
		}));
}

/** Stores a meal, once per task, with its items numbered from 1. A second call for the same task stores nothing. */
export function recordMeal(db: DatabaseSync, meal: { task: string; at: string; items: MealItem[] }): void {
	const inserted = db
		.prepare("INSERT INTO meals (task_id, eaten_at) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM meals WHERE task_id = ?)")
		.run(meal.task, meal.at, meal.task);
	if (inserted.changes === 0) return;
	const mealId = Number(inserted.lastInsertRowid);
	const insert = db.prepare(
		"INSERT INTO meal_items (meal_id, n, food_id, name, words, grams, low_grams, high_grams, kcal, protein, fat, carbs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
	);
	for (const [index, item] of meal.items.entries()) {
		insert.run(
			mealId,
			index + 1,
			item.foodId,
			item.name,
			item.words,
			item.grams,
			item.lowGrams,
			item.highGrams,
			item.kcal,
			item.protein,
			item.fat,
			item.carbs,
		);
	}
}

/** The meal a task stored, or undefined when the task stored none (a removal, or a change that wrote nothing, has no meal). */
export function mealOf(db: DatabaseSync, task: string): StoredMeal | undefined {
	const row = db.prepare("SELECT id, eaten_at, superseded_by FROM meals WHERE task_id = ?").get(task) as Row | undefined;
	if (row === undefined) return undefined;
	const meal: StoredMeal = { at: text(row, "eaten_at"), items: itemsOf(db, number(row, "id")) };
	return row.superseded_by === null ? meal : { ...meal, supersededBy: text(row, "superseded_by") };
}

/** The task whose meal is current in the chain that starts at `task`'s meal. Undefined when a removal ended the chain. */
function currentMealTask(db: DatabaseSync, task: string): string | undefined {
	const seen = new Set<string>();
	let at: string | undefined = task;
	while (at !== undefined && !seen.has(at)) {
		seen.add(at);
		const row = db.prepare("SELECT superseded_by FROM meals WHERE task_id = ?").get(at) as Row | undefined;
		if (row === undefined) return undefined;
		if (row.superseded_by === null) return at;
		at = text(row, "superseded_by");
	}
	return undefined;
}

/**
 * Supersedes the current meal of the chain that starts at `mealTask` with `by`, the task that changes it. A replacement is stored
 * as `by`'s own meal, at the time the old meal had. The chain is walked again here, so a change that came in meanwhile is
 * replaced in turn. Returns false, and writes nothing, when a removal ended the chain.
 */
export function supersedeMeal(
	db: DatabaseSync,
	change: { by: string; mealTask: string; replacement?: { at: string; items: MealItem[] } },
): boolean {
	const current = currentMealTask(db, change.mealTask);
	if (current === undefined) return false;
	db.prepare("UPDATE meals SET superseded_by = ? WHERE task_id = ? AND superseded_by IS NULL").run(change.by, current);
	if (change.replacement !== undefined) {
		recordMeal(db, { task: change.by, at: change.replacement.at, items: change.replacement.items });
	}
	return true;
}

function currentWith(db: DatabaseSync, where: string, args: Array<string | number>): CurrentMeal[] {
	return db
		.prepare(`SELECT id, task_id, eaten_at FROM meals WHERE superseded_by IS NULL AND ${where}`)
		.all(...args)
		.map((row) => ({ task: text(row, "task_id"), at: text(row, "eaten_at"), items: itemsOf(db, number(row, "id")) }));
}

/** The meals nobody superseded, newest first by the time eaten (then by the order stored), at most `limit`. */
export function currentMeals(db: DatabaseSync, limit: number): CurrentMeal[] {
	const meals = db
		.prepare("SELECT id, task_id, eaten_at FROM meals WHERE superseded_by IS NULL ORDER BY eaten_at DESC, id DESC LIMIT ?")
		.all(limit);
	return meals.map((row) => ({ task: text(row, "task_id"), at: text(row, "eaten_at"), items: itemsOf(db, number(row, "id")) }));
}

/** The meals nobody superseded that were eaten at or after `since`, oldest first: the day's meals for a total. */
export function mealsSince(db: DatabaseSync, since: string): CurrentMeal[] {
	return currentWith(db, "eaten_at >= ? ORDER BY eaten_at, id", [since]);
}

/** Your default grams for a food, or undefined when you have not corrected it. */
export function foodDefault(db: DatabaseSync, foodId: number): number | undefined {
	const row = db.prepare("SELECT grams FROM food_defaults WHERE food_id = ?").get(foodId) as Row | undefined;
	return row === undefined ? undefined : number(row, "grams");
}

/** Sets your default grams for a food (replacing the last one). */
export function setFoodDefault(db: DatabaseSync, value: { foodId: number; grams: number; at: string }): void {
	db.prepare(
		"INSERT INTO food_defaults (food_id, grams, set_at) VALUES (?, ?, ?) ON CONFLICT (food_id) DO UPDATE SET grams = excluded.grams, set_at = excluded.set_at",
	).run(value.foodId, value.grams, value.at);
}
