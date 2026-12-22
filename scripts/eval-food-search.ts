/**
 * `npm run eval:food-search`: runs the food search on the real nutrition.db for each case in evals/food-search/cases.json,
 * and reports where the plain food ranks. Each case names the plain food with a regex on its name. The database is opened
 * read-only, and the search only reads it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { paths } from "../src/config.ts";
import { openNutrition, searchFoods } from "../src/workflows/food/nutrition/search.ts";

interface SearchCase {
	query: string;
	expect: string;
}

const file = paths().nutrition;
if (!existsSync(file)) {
	console.log(`No food list at ${file}, so there is nothing to search. Run npm run nutrition:import first.`);
	process.exitCode = 1;
} else {
	const cases = JSON.parse(readFileSync(join(import.meta.dirname, "../evals/food-search/cases.json"), "utf8")) as SearchCase[];
	const db = openNutrition(file);
	let first = 0;
	let inTop = 0;
	for (const { query, expect } of cases) {
		const pattern = new RegExp(expect, "iu");
		const names = searchFoods(db, query).map((food) => food.name);
		const position = names.findIndex((name) => pattern.test(name));
		if (position === 0) first += 1;
		if (position >= 0) inTop += 1;
		if (position >= 0) console.log(`ok    ${query} (${position + 1})`);
		else console.log(`MISS  ${query}: ${names.join(" | ") || "nothing found"}`);
	}
	db.close();
	console.log(`plain food first: ${first} of ${cases.length}, in the top 5: ${inTop} of ${cases.length}`);
}
