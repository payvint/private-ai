import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { buildNutrition, type BuildSource } from "../../../src/workflows/food/nutrition/build.ts";
import { openNutrition } from "../../../src/workflows/food/nutrition/search.ts";
import { scratchFolder } from "../../helpers.ts";

const FIXTURE = resolve(import.meta.dirname, "../../fixtures/food-nutrition");

/** The food list built from the synthetic fixture, opened read-only, with a way to remove its folder. */
export function foodList(): { db: DatabaseSync; remove: () => void } {
	const scratch = scratchFolder("private-ai-food-");
	const out = join(scratch.path, "live", "nutrition.db");
	mkdirSync(join(scratch.path, "live"), { recursive: true });
	const sources: BuildSource[] = [{ name: "foundation", dataType: "foundation_food", dir: join(FIXTURE, "foundation") }];
	buildNutrition(sources, out);
	const db = openNutrition(out);
	return {
		db,
		remove: () => {
			db.close();
			scratch.remove();
		},
	};
}

/** The stored meals, newest first by ID, as rows: the task, its time, the item count and whether something superseded it. */
export function mealRows(db: DatabaseSync): Array<{ task: string; at: string; items: number; by: string | null }> {
	return db
		.prepare(
			"SELECT meals.task_id, meals.eaten_at, meals.superseded_by, (SELECT count(*) FROM meal_items WHERE meal_id = meals.id) AS items FROM meals ORDER BY meals.id",
		)
		.all()
		.map((row) => ({
			task: String(row.task_id),
			at: String(row.eaten_at),
			items: Number(row.items),
			by: row.superseded_by === null ? null : String(row.superseded_by),
		}));
}
