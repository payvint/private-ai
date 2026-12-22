import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildNutrition } from "../../../../src/workflows/food/nutrition/build.ts";
import { openNutrition, searchFoods } from "../../../../src/workflows/food/nutrition/search.ts";
import { scratchFolder } from "../../../helpers.ts";

/** Synthetic foods, one source. A food with kcal null gets no energy row. */
function buildList(folder: string, foods: Array<[string, number | null]>): DatabaseSync {
	mkdirSync(folder, { recursive: true });
	const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
	const food = foods.map(([name], i) => `${i + 1},foundation_food,${quoted(name)},1,2025-01-01`);
	const energy = foods.flatMap(([, kcal], i) => (kcal === null ? [] : [`${i + 1},${i + 1},1008,${kcal}`]));
	writeFileSync(join(folder, "food.csv"), `${["fdc_id,data_type,description,food_category_id,publication_date", ...food].join("\n")}\n`);
	writeFileSync(join(folder, "food_nutrient.csv"), `${["id,fdc_id,nutrient_id,amount", ...energy].join("\n")}\n`);
	writeFileSync(join(folder, "food_portion.csv"), "id,fdc_id,amount,measure_unit_id,portion_description,modifier,gram_weight\n");
	writeFileSync(join(folder, "measure_unit.csv"), "id,name\n");
	const out = join(folder, "nutrition.db");
	buildNutrition([{ name: "foundation", dataType: "foundation_food", dir: folder }], out);
	return openNutrition(out);
}

const LIST: Array<[string, number | null]> = [
	["Rice, cooked, NFS", 130],
	["Rice, black, unenriched, raw", 340],
	["Snacks, rice cakes, brown rice, rye", 380],
	["Rice cakes, plain", 390],
	["Bread, white, toasted", 270],
	["Bread, rye, toasted", 259],
	["Melba toast", 390],
	["Oatmeal, NFS", 68],
	["BURGER KING, Hamburger", 250],
	["Hamburger, plain", 295],
	["Eggs, Grade A, Large, egg yolk", 322],
	["Egg, whole, raw", 143],
	["Egg, NFS", null],
	["Tomatoes, canned", 20],
	["Tomato, red, raw", 18],
];

function names(db: DatabaseSync, query: string): string[] {
	return searchFoods(db, query).map((food) => food.name);
}

describe("searchFoods ranking on a synthetic list", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: DatabaseSync;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-rank-");
		db = buildList(join(scratch.path, "list"), LIST);
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	it("gives the plain rice first, and no rice cake before it", () => {
		const found = names(db, "rice white");
		expect(found[0]).toBe("Rice, cooked, NFS");
		expect(found.indexOf("Rice, cooked, NFS")).toBeLessThan(found.findIndex((name) => /rice cakes/u.test(name)));
	});

	it("gives the white bread for toast, from the synonym", () => {
		expect(names(db, "toast")[0]).toBe("Bread, white, toasted");
	});

	it("gives the oatmeal for porridge, from the synonym", () => {
		expect(names(db, "porridge")[0]).toBe("Oatmeal, NFS");
	});

	it("puts the plain hamburger before the brand that has the same word", () => {
		const found = names(db, "hamburger");
		expect(found.indexOf("Hamburger, plain")).toBeLessThan(found.indexOf("BURGER KING, Hamburger"));
	});

	it("gives the whole egg before the yolk", () => {
		const found = names(db, "eggs");
		expect(found.indexOf("Egg, whole, raw")).toBeLessThan(found.indexOf("Eggs, Grade A, Large, egg yolk"));
	});

	it("puts a food with no kcal after the foods with kcal", () => {
		const found = names(db, "egg");
		expect(found.at(-1)).toBe("Egg, NFS");
	});

	it("matches a plural query to a singular name and back", () => {
		expect(names(db, "tomatoes")).toEqual(names(db, "tomato"));
		expect(names(db, "tomatoes")).toContain("Tomato, red, raw");
		expect(names(db, "egg")).toEqual(names(db, "eggs"));
	});

	it("looks at more candidates than the limit, so the plain food is not lost to the limit", () => {
		// Fifty short names match "rice" better by BM25 than the long plain food, so the plain food is only in the candidates, not the first five.
		const many: Array<[string, number | null]> = Array.from({ length: 50 }, (_, i) => [`Rice, black, red, wild ${i}`, 300]);
		many.push(["Rice, cooked, NFS, fat added, cooking method made of in with and or", 130]);
		const big = buildList(join(scratch.path, "big"), many);
		expect(searchFoods(big, "rice")[0]?.name).toBe("Rice, cooked, NFS, fat added, cooking method made of in with and or");
		big.close();
	});
});
