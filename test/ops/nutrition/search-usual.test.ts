import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BuildSource, buildNutrition } from "../../../src/ops/nutrition/build.ts";
import { openNutrition, searchFoods } from "../../../src/ops/nutrition/search.ts";
import { scratchFolder } from "../../helpers.ts";

const BREAST = "Chicken, broilers or fryers, breast, meat only, cooked, roasted";
const LETTUCE = "Lettuce, salad with assorted vegetables including tomatoes and/or carrots, no dressing";

/** Synthetic foods of one source folder. Each food gets 100 kcal. */
function writeSource(folder: string, name: string, dataType: string, foods: string[], ids: number[] = foods.map((_, i) => i + 1)): BuildSource {
	mkdirSync(folder, { recursive: true });
	const quoted = (food: string) => `"${food.replaceAll('"', '""')}"`;
	const lines = foods.map((food, i) => `${ids[i]},${dataType},${quoted(food)},1,2025-01-01`);
	const energy = ids.map((id) => `${id},${id},1008,100`);
	writeFileSync(join(folder, "food.csv"), `${["fdc_id,data_type,description,food_category_id,publication_date", ...lines].join("\n")}\n`);
	writeFileSync(join(folder, "food_nutrient.csv"), `${["id,fdc_id,nutrient_id,amount", ...energy].join("\n")}\n`);
	writeFileSync(join(folder, "food_portion.csv"), "id,fdc_id,amount,measure_unit_id,portion_description,modifier,gram_weight\n");
	writeFileSync(join(folder, "measure_unit.csv"), "id,name\n");
	return { name, dataType, dir: folder };
}

const WHITE = "Bread, white";
const RYE = "Bread, rye";

const LIST = [BREAST, "Chicken, meatless", "Chicken, ground, raw", "Soup, chicken", "Pea salad", LETTUCE, "Fruit salad", WHITE, RYE];

describe("searchFoods with the usual foods", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: DatabaseSync;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-usual-");
		const out = join(scratch.path, "nutrition.db");
		buildNutrition([writeSource(join(scratch.path, "list"), "foundation", "foundation_food", LIST)], out);
		db = openNutrition(out);
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	const names = (query: string) => searchFoods(db, query).map((food) => food.name);

	it("gives only the usual chicken breast for chicken", () => {
		expect(names("chicken")).toEqual([BREAST]);
	});

	it("gives the usual chicken breast for chickens and for chicken cooked", () => {
		expect(names("chickens")).toEqual([BREAST]);
		expect(names("chicken cooked")).toEqual([BREAST]);
	});

	it("gives the soup for chicken soup, and not only the breast", () => {
		expect(names("chicken soup")).toContain("Soup, chicken");
		expect(names("chicken soup")).not.toEqual([BREAST]);
	});

	it("gives only the usual lettuce salad for salad", () => {
		expect(names("salad")).toEqual([LETTUCE]);
	});

	it("gives only the usual white bread for bread", () => {
		expect(names("bread")).toEqual([WHITE]);
	});

	it("gives the rye bread first for rye bread", () => {
		expect(names("rye bread")[0]).toBe(RYE);
	});

	it("gives the white bread first for white bread, which is not the usual path", () => {
		expect(names("white bread")[0]).toBe(WHITE);
	});

	it("gives the pea salad for pea salad, and the fruit salad for fruit salad", () => {
		expect(names("pea salad")).toEqual(["Pea salad"]);
		expect(names("fruit salad")).toEqual(["Fruit salad"]);
	});

	it("falls back to the ranked search when the list has no food of the usual name", () => {
		const out = join(scratch.path, "no-breast.db");
		db.close();
		const sources = [writeSource(join(scratch.path, "short"), "foundation", "foundation_food", ["Chicken, meatless", "Chicken, ground, raw"])];
		buildNutrition(sources, out);
		db = openNutrition(out);
		expect(names("chicken")).toEqual(expect.arrayContaining(["Chicken, meatless", "Chicken, ground, raw"]));
		expect(names("chicken").length).toBeGreaterThan(1);
	});

	it("gives the usual food from the first source, then the lowest id, when several share its name", () => {
		const out = join(scratch.path, "twins.db");
		db.close();
		const sources = [
			writeSource(join(scratch.path, "sr"), "sr_legacy", "sr_legacy_food", [BREAST]),
			writeSource(join(scratch.path, "found"), "foundation", "foundation_food", [BREAST], [500]),
		];
		buildNutrition(sources, out);
		db = openNutrition(out);
		const found = searchFoods(db, "chicken");
		expect(found).toHaveLength(1);
		expect(found[0]?.source).toBe("foundation");
	});

	it("gives the lower id when two foods of one source share the usual name", () => {
		const out = join(scratch.path, "same-source.db");
		db.close();
		buildNutrition([writeSource(join(scratch.path, "twin"), "foundation", "foundation_food", [BREAST, BREAST], [6, 5])], out);
		db = openNutrition(out);
		expect(searchFoods(db, "chicken")[0]?.id).toBe(5);
	});

	it("puts a food from a source not in the config after the configured sources", () => {
		const out = join(scratch.path, "unknown.db");
		db.close();
		const sources = [
			writeSource(join(scratch.path, "other"), "elsewhere", "foundation_food", [BREAST], [1]),
			writeSource(join(scratch.path, "sr"), "sr_legacy", "sr_legacy_food", [BREAST], [2]),
		];
		buildNutrition(sources, out);
		db = openNutrition(out);
		expect(searchFoods(db, "chicken")[0]?.source).toBe("sr_legacy");
	});
});
