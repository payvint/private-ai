import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildNutrition, type BuildSource } from "../../../../src/workflows/food/nutrition/build.ts";
import { foodById, openNutrition, searchFoods } from "../../../../src/workflows/food/nutrition/search.ts";
import { scratchFolder } from "../../../helpers.ts";

const FIXTURE = resolve(import.meta.dirname, "../../../fixtures/nutrition");

function fixtureSources(): BuildSource[] {
	return [
		{ name: "foundation", dataType: "foundation_food", dir: join(FIXTURE, "foundation") },
		{ name: "sr_legacy", dataType: "sr_legacy_food", dir: join(FIXTURE, "sr_legacy") },
		{ name: "fndds", dataType: "survey_fndds_food", dir: join(FIXTURE, "fndds") },
	];
}

/** A source of one food in a folder of its own, with empty nutrient and portion tables. */
function makeSource(folder: string, name: string, dataType: string, foods: Array<[string, string]>): BuildSource {
	mkdirSync(folder, { recursive: true });
	const lines = foods.map(([id, description]) => `${id},${dataType},"${description}",1,2025-01-01`);
	writeFileSync(join(folder, "food.csv"), `${["fdc_id,data_type,description,food_category_id,publication_date", ...lines].join("\n")}\n`);
	writeFileSync(join(folder, "food_nutrient.csv"), "id,fdc_id,nutrient_id,amount\n");
	writeFileSync(join(folder, "food_portion.csv"), "id,fdc_id,amount,measure_unit_id,portion_description,modifier,gram_weight\n");
	writeFileSync(join(folder, "measure_unit.csv"), "id,name\n");
	return { name, dataType, dir: folder };
}

describe("searchFoods on the built fixture", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: ReturnType<typeof openNutrition>;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-search-");
		const out = join(scratch.path, "nutrition.db");
		buildNutrition(fixtureSources(), out);
		db = openNutrition(out);
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	it("finds 'Bananas, raw' for 'banana', in the top 5, with its values and portions", () => {
		const foods = searchFoods(db, "banana");
		expect(foods.length).toBeLessThanOrEqual(5);
		expect(foods.find((food) => food.name === "Bananas, raw")).toEqual({
			id: 1001,
			name: "Bananas, raw",
			source: "foundation",
			per100g: { kcal: 90, protein: 1.1, fat: 0.3, carbs: 22.8, fiber: 2.6 },
			portions: [
				{ label: "1 cup, medium", grams: 118 },
				{ label: "Quantity not specified", grams: 50 },
			],
		});
	});

	it("finds the banana foods of every source", () => {
		const names = searchFoods(db, "banana").map((food) => food.name);
		expect(names).toEqual(expect.arrayContaining(["Bananas, raw", "Banana, raw", "Bananas with peel, raw"]));
	});

	it("ranks by source before the name length: Bananas, raw (foundation) before the shorter Banana, raw (sr_legacy)", () => {
		const names = searchFoods(db, "raw banana").map((food) => food.name);
		expect(names.indexOf("Bananas, raw")).toBeGreaterThanOrEqual(0);
		expect(names.indexOf("Bananas, raw")).toBeLessThan(names.indexOf("Banana, raw"));
	});

	it("needs every word of a query first, so a two-word query narrows the result", () => {
		const names = searchFoods(db, "banana raw").map((food) => food.name);
		expect(names).toContain("Bananas, raw");
		expect(names).not.toContain('Bread, banana, "homestyle"');
	});

	it("matches the words in any order, not as a phrase", () => {
		const names = searchFoods(db, "raw banana").map((food) => food.name);
		expect(names).toContain("Bananas, raw");
		expect(names).not.toContain('Bread, banana, "homestyle"');
	});

	it("keeps a quote inside a word as a separator, and ignores a word with no letters or digits", () => {
		expect(searchFoods(db, 'Bananas"raw').map((food) => food.name)).toContain("Bananas, raw");
		expect(searchFoods(db, "banana raw ...")).toEqual(searchFoods(db, "banana raw"));
	});

	it("falls back to any word when no food has all of them", () => {
		const names = searchFoods(db, "banana chicken").map((food) => food.name);
		expect(names).toContain("Bananas, raw");
		expect(names).toContain("Chicken breast, roasted, no skin");
	});

	it("gives null for a nutrient a food lacks, and empty portions for a food with none", () => {
		const chicken = searchFoods(db, "chicken")[0];
		expect(chicken?.per100g.fiber).toBeNull();
		expect(chicken?.portions).toEqual([{ label: "1 cup, chopped", grams: 140 }]);
	});

	it("does not throw on punctuation or quotes in a word", () => {
		expect(searchFoods(db, 'banana"').map((food) => food.name)).toContain("Bananas, raw");
		expect(searchFoods(db, "banana,").map((food) => food.name)).toContain("Bananas, raw");
	});

	it("gives an empty list for a query with no words, or only punctuation", () => {
		for (const query of ["", "   ", '"', '""', "...", "()", ",;:"]) {
			expect(searchFoods(db, query)).toEqual([]);
		}
	});

	it("gives a food by its id, as the search gives it, and undefined for an id the file lacks", () => {
		const banana = searchFoods(db, "banana").find((food) => food.name === "Bananas, raw");
		expect(foodById(db, 1001)).toEqual(banana);
		expect(foodById(db, 999999)).toBeUndefined();
	});

	it("gives an empty list when nothing matches", () => {
		expect(searchFoods(db, "dragonfruit")).toEqual([]);
	});

	it("returns the searchLimit from config by default, and the limit it is given", () => {
		expect(searchFoods(db, "banana")).toHaveLength(5);
		expect(searchFoods(db, "banana", 2)).toHaveLength(2);
	});

	it("opens the file read-only", () => {
		expect(() => db.exec("DELETE FROM foods")).toThrow();
	});

	it("throws for a file that is not there", () => {
		expect(() => openNutrition(join(scratch.path, "none.db"))).toThrow();
	});
});

describe("searchFoods, source order", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-tie-");
	});
	afterEach(() => {
		scratch.remove();
	});

	it("breaks a tie of name and score by foundation, then sr_legacy, then fndds", () => {
		const sources = [
			makeSource(join(scratch.path, "fndds"), "fndds", "survey_fndds_food", [["9001", "Rice, white"]]),
			makeSource(join(scratch.path, "sr"), "sr_legacy", "sr_legacy_food", [["9002", "Rice, white"]]),
			makeSource(join(scratch.path, "found"), "foundation", "foundation_food", [["9003", "Rice, white"]]),
		];
		const out = join(scratch.path, "nutrition.db");
		buildNutrition(sources, out);
		const db = openNutrition(out);
		expect(searchFoods(db, "rice").map((food) => food.source)).toEqual(["foundation", "sr_legacy", "fndds"]);
		db.close();
	});
});
