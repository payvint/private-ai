import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildNutrition, type BuildSource, findFoodDir, portionLabel } from "../../../../src/workflows/food/nutrition/build.ts";
import { scratchFolder } from "../../../helpers.ts";

const FIXTURE = resolve(import.meta.dirname, "../../../fixtures/nutrition");

function sources(): BuildSource[] {
	return [
		{ name: "foundation", dataType: "foundation_food", dir: join(FIXTURE, "foundation") },
		{ name: "sr_legacy", dataType: "sr_legacy_food", dir: join(FIXTURE, "sr_legacy") },
		{ name: "fndds", dataType: "survey_fndds_food", dir: join(FIXTURE, "fndds"), nutrientNumbers: true },
	];
}

/** The FNDDS fixture, copied to a folder of the test's own, so a test can change its files. */
function fnddsCopy(scratchPath: string): string {
	const copy = join(scratchPath, "fndds-copy");
	cpSync(join(FIXTURE, "fndds"), copy, { recursive: true });
	return copy;
}

function foodNamed(db: DatabaseSync, name: string): Record<string, unknown> {
	const row = db.prepare("SELECT * FROM foods WHERE name = ?").get(name);
	if (row === undefined) throw new Error(`no food named ${name}`);
	return { ...row };
}

describe("buildNutrition", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let out: string;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-build-");
		out = join(scratch.path, "live", "nutrition.db");
	});
	afterEach(() => {
		scratch.remove();
	});

	it("counts the foods per source, and skips the sample and sub-sample rows", () => {
		const summary = buildNutrition(sources(), out);
		expect(summary.foods).toEqual({ foundation: 4, sr_legacy: 4, fndds: 3 });
		const db = new DatabaseSync(out, { readOnly: true });
		const names = db.prepare("SELECT name FROM foods").all().map((row) => row.name);
		db.close();
		expect(names).not.toContain("Bananas, sub-sample");
		expect(names).not.toContain("Apple, sample");
		expect(names).toHaveLength(11);
	});

	it("keeps a description with its comma and doubled quote", () => {
		buildNutrition(sources(), out);
		const db = new DatabaseSync(out, { readOnly: true });
		expect(foodNamed(db, 'Bread, banana, "homestyle"')).toMatchObject({ id: 1002, source: "foundation" });
		db.close();
	});

	it("takes the first nutrient id a food has, and only the fields we use", () => {
		buildNutrition(sources(), out);
		const db = new DatabaseSync(out, { readOnly: true });
		// Bananas: kcal from 1008, carbs from 1005 (not 1050).
		expect(foodNamed(db, "Bananas, raw")).toMatchObject({ kcal: 90, protein: 1.1, fat: 0.3, carbs: 22.8, fiber: 2.6 });
		// Olive oil has only the Atwater ids: 2048 wins over 2047 for kcal; carbs fall back to 1050.
		expect(foodNamed(db, "Olive oil, extra")).toMatchObject({ kcal: 900, fat: 100, carbs: 0 });
		// Chicken has only 2047 for energy, and no fiber.
		expect(foodNamed(db, "Chicken breast, roasted, no skin")).toMatchObject({ kcal: 120, protein: 24, carbs: 0, fiber: null });
		db.close();
	});

	it("gives FNDDS foods their values, from the nutrient numbers in its food_nutrient.csv", () => {
		buildNutrition(sources(), out);
		const db = new DatabaseSync(out, { readOnly: true });
		expect(foodNamed(db, "Banana bread, homemade")).toMatchObject({ id: 3001, source: "fndds", kcal: 340, protein: 6.5, fat: 11, carbs: 50, fiber: null });
		expect(foodNamed(db, "Bananas with peel, raw")).toMatchObject({ kcal: 89, protein: null, carbs: 23 });
		expect(foodNamed(db, "Oatmeal, cooked with water")).toMatchObject({ kcal: 68, protein: 2.4, fiber: 10 });
		db.close();
	});

	it("reads an FNDDS number written as 208.0 as 208", () => {
		const copy = fnddsCopy(scratch.path);
		writeFileSync(join(copy, "nutrient.csv"), '"id","name","unit_name","nutrient_nbr","rank"\n"1008","Energy","KCAL","208.0","300.0"\n');
		buildNutrition([{ name: "fndds", dataType: "survey_fndds_food", dir: copy, nutrientNumbers: true }], out);
		const db = new DatabaseSync(out, { readOnly: true });
		expect(foodNamed(db, "Banana bread, homemade")).toMatchObject({ kcal: 340 });
		db.close();
	});

	it("maps a nutrient number once, to the first id in nutrient.csv", () => {
		const copy = fnddsCopy(scratch.path);
		appendFileSync(join(copy, "nutrient.csv"), '"1003","Protein","G","208","600.0"\n');
		buildNutrition([{ name: "fndds", dataType: "survey_fndds_food", dir: copy, nutrientNumbers: true }], out);
		const db = new DatabaseSync(out, { readOnly: true });
		expect(foodNamed(db, "Banana bread, homemade")).toMatchObject({ kcal: 340, protein: 6.5 });
		db.close();
	});

	it("does not map a nutrient.csv row that has no number, even to the id 0 a row might give", () => {
		const copy = fnddsCopy(scratch.path);
		writeFileSync(join(copy, "nutrient.csv"), '"id","name","unit_name","nutrient_nbr","rank"\n"1008","Energy","KCAL","","300.0"\n');
		writeFileSync(join(copy, "food_nutrient.csv"), "id,fdc_id,nutrient_id,amount,data_points,derivation_id\n1,3001,0,777,0,0\n");
		buildNutrition([{ name: "fndds", dataType: "survey_fndds_food", dir: copy, nutrientNumbers: true }], out);
		const db = new DatabaseSync(out, { readOnly: true });
		expect(foodNamed(db, "Banana bread, homemade")).toMatchObject({ kcal: null });
		db.close();
	});

	it("skips an FNDDS row whose number has no nutrient id, and keeps the rest", () => {
		const copy = fnddsCopy(scratch.path);
		appendFileSync(join(copy, "food_nutrient.csv"), "50,3001,999,5,0,0\n");
		buildNutrition([{ name: "fndds", dataType: "survey_fndds_food", dir: copy, nutrientNumbers: true }], out);
		const db = new DatabaseSync(out, { readOnly: true });
		expect(foodNamed(db, "Banana bread, homemade")).toMatchObject({ kcal: 340, protein: 6.5 });
		db.close();
	});

	it("does not read FNDDS numbers as nutrient ids when the source has no nutrientNumbers flag", () => {
		const plain: BuildSource = { name: "fndds", dataType: "survey_fndds_food", dir: join(FIXTURE, "fndds") };
		buildNutrition([plain], out);
		const db = new DatabaseSync(out, { readOnly: true });
		expect(foodNamed(db, "Banana bread, homemade")).toMatchObject({ kcal: null, protein: null, carbs: null });
		db.close();
	});

	it("keeps the portions with grams, and skips the zero-gram and unweighed ones", () => {
		buildNutrition(sources(), out);
		const db = new DatabaseSync(out, { readOnly: true });
		const portionsOf = (name: string) =>
			db
				.prepare("SELECT label, grams FROM portions JOIN foods ON foods.id = portions.food_id WHERE foods.name = ? ORDER BY portions.rowid")
				.all(name)
				.map((row) => ({ ...row }));
		expect(portionsOf("Bananas, raw")).toEqual([
			{ label: "1 cup, medium", grams: 118 },
			{ label: "Quantity not specified", grams: 50 },
		]);
		expect(portionsOf('Bread, banana, "homestyle"')).toEqual([{ label: "1 slice, toasted", grams: 30 }]);
		expect(portionsOf("Chicken breast, roasted, no skin")).toEqual([{ label: "1 cup, chopped", grams: 140 }]);
		expect(portionsOf("Banana, raw")).toEqual([{ label: "1 medium (7\" to 7-7/8\" long)", grams: 118 }]);
		expect(portionsOf("Banana bread, homemade")).toEqual([{ label: "1 slice", grams: 70 }]);
		expect(portionsOf("Bananas with peel, raw")).toEqual([{ label: "1 medium, with peel", grams: 118 }]);
		expect(portionsOf("Oatmeal, cooked with water")).toEqual([{ label: "Quantity not specified", grams: 240 }]);
		db.close();
	});

	it("returns the portion total, and the file size in bytes", () => {
		const summary = buildNutrition(sources(), out);
		expect(summary.portions).toBe(10);
		expect(summary.bytes).toBe(statSync(out).size);
		expect(summary.bytes).toBeGreaterThan(0);
	});

	it("records the import time and the foods per source in meta", () => {
		buildNutrition(sources(), out);
		const db = new DatabaseSync(out, { readOnly: true });
		const meta = Object.fromEntries(db.prepare("SELECT key, value FROM meta").all().map((row) => [row.key, row.value]));
		db.close();
		expect(meta.imported_at).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
		expect(meta).toMatchObject({ "foods.foundation": "4", "foods.sr_legacy": "4", "foods.fndds": "3" });
	});

	it("writes a .tmp file, then renames it, and makes the file private", () => {
		buildNutrition(sources(), out);
		expect(existsSync(out)).toBe(true);
		expect(existsSync(`${out}.tmp`)).toBe(false);
		expect(statSync(out).mode & 0o777).toBe(0o600);
	});

	it("leaves the old file in place when a build throws", () => {
		mkdirSync(join(scratch.path, "live"), { recursive: true });
		writeFileSync(out, "old file");
		const broken = [...sources(), { name: "missing", dataType: "x", dir: join(scratch.path, "no-such-folder") }];
		expect(() => buildNutrition(broken, out)).toThrow();
		expect(statSync(out).size).toBe("old file".length);
		expect(existsSync(`${out}.tmp`)).toBe(false);
	});

	it("skips a food whose id a previous source already put in the file", () => {
		const again = [...sources(), { name: "copy", dataType: "foundation_food", dir: join(FIXTURE, "foundation") }];
		const summary = buildNutrition(again, out);
		expect(summary.foods.copy).toBe(0);
		expect(summary.portions).toBe(10);
	});

	it("closes its database, after a build and after a failed one", () => {
		const broken = [{ name: "missing", dataType: "x", dir: join(scratch.path, "no-such-folder") }];
		const before = openFiles();
		for (let i = 0; i < 20; i += 1) {
			buildNutrition(sources(), out);
			expect(() => buildNutrition(broken, out)).toThrow();
		}
		expect(openFiles()).toBe(before);
	});

	it("reads a column the file lacks as empty text", () => {
		const copy = join(scratch.path, "copy");
		cpSync(join(FIXTURE, "foundation"), copy, { recursive: true });
		writeFileSync(join(copy, "food_portion.csv"), "id,fdc_id,amount,measure_unit_id,portion_description,gram_weight\n1,1001,1,1,,118\n");
		buildNutrition([{ name: "foundation", dataType: "foundation_food", dir: copy }], out);
		const db = new DatabaseSync(out, { readOnly: true });
		const labels = db.prepare("SELECT label FROM portions").all().map((row) => row.label);
		db.close();
		expect(labels).toEqual(["1 cup"]);
	});

	it("makes the folder of the output if it is missing", () => {
		buildNutrition(sources(), join(scratch.path, "a", "b", "nutrition.db"));
		expect(existsSync(join(scratch.path, "a", "b", "nutrition.db"))).toBe(true);
	});
});

/** The files this process has open, from the operating system's list of descriptors. */
function openFiles(): number {
	return readdirSync("/dev/fd").length;
}

describe("findFoodDir", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-find-");
	});
	afterEach(() => {
		scratch.remove();
	});

	it("finds the folder that holds food.csv, below the unpacked folder", () => {
		mkdirSync(join(scratch.path, "FoodData_Central_x"), { recursive: true });
		writeFileSync(join(scratch.path, "FoodData_Central_x", "food.csv"), "fdc_id\n");
		expect(findFoodDir(scratch.path)).toBe(join(scratch.path, "FoodData_Central_x"));
	});

	it("returns the folder itself when food.csv is there", () => {
		writeFileSync(join(scratch.path, "food.csv"), "fdc_id\n");
		expect(findFoodDir(scratch.path)).toBe(scratch.path);
	});

	it("looks three folders down, and no further", () => {
		mkdirSync(join(scratch.path, "a", "b", "c"), { recursive: true });
		writeFileSync(join(scratch.path, "a", "b", "c", "food.csv"), "fdc_id\n");
		expect(findFoodDir(scratch.path)).toBe(join(scratch.path, "a", "b", "c"));
		mkdirSync(join(scratch.path, "a", "b", "c", "d"), { recursive: true });
		writeFileSync(join(scratch.path, "a", "b", "c", "d", "food.csv"), "fdc_id\n");
		rmSync(join(scratch.path, "a", "b", "c", "food.csv"));
		expect(() => findFoodDir(scratch.path)).toThrow("food.csv");
	});

	it("skips a file beside the folders, and a folder without food.csv that comes first", () => {
		writeFileSync(join(scratch.path, "a_download.zip"), "zip");
		mkdirSync(join(scratch.path, "a_other"));
		mkdirSync(join(scratch.path, "b_food"));
		writeFileSync(join(scratch.path, "b_food", "food.csv"), "fdc_id\n");
		expect(findFoodDir(scratch.path)).toBe(join(scratch.path, "b_food"));
	});

	it("throws when no food.csv is there", () => {
		expect(() => findFoodDir(scratch.path)).toThrow("food.csv");
	});
});

describe("portionLabel", () => {
	const row = (fields: Record<string, string>) => ({
		portion_description: "",
		amount: "",
		measure_unit_id: "",
		modifier: "",
		...fields,
	});
	const units = new Map([
		["1", "cup"],
		["2", "undetermined"],
	]);

	it("uses the description whenever it has one, 'Quantity not specified' included: it is USDA's usual serving", () => {
		expect(portionLabel(row({ portion_description: "1 tablespoon", amount: "2", measure_unit_id: "1" }), units)).toBe("1 tablespoon");
		expect(portionLabel(row({ portion_description: "Quantity not specified", amount: "1", measure_unit_id: "1", modifier: "sliced" }), units)).toBe(
			"Quantity not specified",
		);
	});

	it("builds the label from the amount, the unit and the modifier when there is no description", () => {
		expect(portionLabel(row({ portion_description: "", amount: "1", measure_unit_id: "1", modifier: "sliced" }), units)).toBe("1 cup, sliced");
	});

	it("leaves out an 'undetermined' unit and an unknown unit", () => {
		expect(portionLabel(row({ amount: "1", measure_unit_id: "2", modifier: "raw" }), units)).toBe("1, raw");
		expect(portionLabel(row({ amount: "3", measure_unit_id: "99" }), units)).toBe("3");
	});

	it("joins a modifier in brackets with a space, and a modifier alone without a comma", () => {
		expect(portionLabel(row({ amount: "1", measure_unit_id: "1", modifier: "(8 oz)" }), units)).toBe("1 cup (8 oz)");
		expect(portionLabel(row({ modifier: "large" }), units)).toBe("large");
	});

	it("trims the description, the amount, the unit and the modifier", () => {
		expect(portionLabel(row({ portion_description: "  1 tablespoon " }), units)).toBe("1 tablespoon");
		expect(portionLabel(row({ amount: " 2 ", measure_unit_id: "1 " }), new Map([["1 ", " cup "]]))).toBe("2 cup");
		expect(portionLabel(row({ amount: "1", modifier: " sliced " }), units)).toBe("1, sliced");
	});

	it("is empty when nothing says anything", () => {
		expect(portionLabel(row({}), units)).toBe("");
	});
});
