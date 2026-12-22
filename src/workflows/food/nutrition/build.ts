import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { privateFile } from "../../../store/files.ts";
import { CONFIG } from "../../../config.ts";
import { readCsvRows } from "./csv.ts";
import { NUTRITION_SCHEMA } from "./schema.ts";

/** One USDA download, unzipped: the CSVs are in `dir`, and only foods of `dataType` are kept. */
export interface BuildSource {
	name: string;
	dataType: string;
	dir: string;
	/**
	 * FNDDS: its food_nutrient.csv gives the old nutrient number ("208" for energy), not the FDC id. The folder's nutrient.csv
	 * maps each number to its id. Other sources give the id itself.
	 */
	nutrientNumbers?: boolean;
}

export interface BuildSummary {
	/** The foods kept from each source, by source name. */
	foods: Record<string, number>;
	portions: number;
	/** The size of the finished file. */
	bytes: number;
}

type Row = Record<string, string>;
type Field = keyof typeof CONFIG.nutrition.nutrients;

const FIELDS = Object.keys(CONFIG.nutrition.nutrients) as Field[];
const UNDETERMINED_UNIT = "undetermined";

/**
 * Builds the nutrition database at `out` from the sources. It writes `out.tmp` and renames it at the end, so a build that
 * fails leaves the old file in place.
 */
export function buildNutrition(sources: readonly BuildSource[], out: string): BuildSummary {
	mkdirSync(dirname(out), { recursive: true });
	const tmp = `${out}.tmp`;
	rmSync(tmp, { force: true });
	privateFile(tmp);
	const db = new DatabaseSync(tmp);
	let summary: Omit<BuildSummary, "bytes">;
	try {
		summary = fill(db, sources);
	} catch (error) {
		db.close();
		rmSync(tmp, { force: true });
		throw error;
	}
	db.close();
	renameSync(tmp, out);
	return { ...summary, bytes: statSync(out).size };
}

function fill(db: DatabaseSync, sources: readonly BuildSource[]): Omit<BuildSummary, "bytes"> {
	db.exec(NUTRITION_SCHEMA);
	db.exec("BEGIN");
	const foods: Record<string, number> = {};
	let portions = 0;
	const seen = new Set<string>();
	for (const source of sources) {
		const kept = readFoods(source, seen);
		const nutrients = readNutrients(source, kept);
		writeFoods(db, source.name, kept, nutrients);
		portions += writePortions(db, source.dir, kept);
		foods[source.name] = kept.size;
	}
	db.exec("INSERT INTO foods_fts(foods_fts) VALUES('rebuild')");
	writeMeta(db, foods);
	db.exec("COMMIT");
	return { foods, portions };
}

/** The foods of the source's data type, by fdc_id. An id already kept from an earlier source is skipped. */
function readFoods(source: BuildSource, seen: Set<string>): Map<string, string> {
	const kept = new Map<string, string>();
	for (const row of readCsvRows(join(source.dir, "food.csv"))) {
		if (col(row, "data_type") !== source.dataType || seen.has(col(row, "fdc_id"))) continue;
		seen.add(col(row, "fdc_id"));
		kept.set(col(row, "fdc_id"), col(row, "description"));
	}
	return kept;
}

/** Per food, the first amount of each USDA nutrient id, for the ids we use. */
function readNutrients(source: BuildSource, kept: ReadonlyMap<string, string>): Map<string, Map<number, number>> {
	const wanted = new Set(Object.values(CONFIG.nutrition.nutrients).flat());
	const ids = source.nutrientNumbers ? nutrientIdsByNumber(source.dir) : undefined;
	const byFood = new Map<string, Map<number, number>>();
	for (const row of readCsvRows(join(source.dir, "food_nutrient.csv"))) {
		const fdc = col(row, "fdc_id");
		const nutrient = nutrientId(row, ids);
		if (nutrient === undefined || !kept.has(fdc) || !wanted.has(nutrient) || col(row, "amount") === "") continue;
		const values = byFood.get(fdc) ?? new Map<number, number>();
		if (!values.has(nutrient)) values.set(nutrient, Number(col(row, "amount")));
		byFood.set(fdc, values);
	}
	return byFood;
}

/** The nutrient id of a row: its nutrient_id, or for FNDDS the id its number maps to (undefined when none does). */
function nutrientId(row: Row, ids: ReadonlyMap<number, number> | undefined): number | undefined {
	const value = Number(col(row, "nutrient_id"));
	return ids === undefined ? value : ids.get(value);
}

/** FNDDS's nutrient.csv: each nutrient number ("208", "205.2") to its id, the first row of a number winning. */
function nutrientIdsByNumber(dir: string): Map<number, number> {
	const ids = new Map<number, number>();
	for (const row of readCsvRows(join(dir, "nutrient.csv"))) {
		const number = Number(col(row, "nutrient_nbr"));
		if (col(row, "nutrient_nbr") !== "" && !ids.has(number)) ids.set(number, Number(col(row, "id")));
	}
	return ids;
}

function writeFoods(db: DatabaseSync, source: string, kept: ReadonlyMap<string, string>, nutrients: ReadonlyMap<string, Map<number, number>>): void {
	const insert = db.prepare("INSERT INTO foods (id, name, source, kcal, protein, fat, carbs, fiber) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
	for (const [fdc, name] of kept) {
		const values = nutrients.get(fdc);
		const field = (key: Field): number | null => {
			for (const id of CONFIG.nutrition.nutrients[key]) {
				const value = values?.get(id);
				if (value !== undefined) return value;
			}
			return null;
		};
		insert.run(Number(fdc), name, source, ...FIELDS.map(field));
	}
}

/** The portions with a gram weight above zero, of the foods kept. */
function writePortions(db: DatabaseSync, dir: string, kept: ReadonlyMap<string, string>): number {
	const units = new Map<string, string>();
	for (const row of readCsvRows(join(dir, "measure_unit.csv"))) units.set(col(row, "id"), col(row, "name"));
	const insert = db.prepare("INSERT INTO portions (food_id, label, grams) VALUES (?, ?, ?)");
	let count = 0;
	for (const row of readCsvRows(join(dir, "food_portion.csv"))) {
		const grams = Number(col(row, "gram_weight"));
		if (!kept.has(col(row, "fdc_id")) || !(grams > 0)) continue;
		insert.run(Number(col(row, "fdc_id")), portionLabel(row, units), grams);
		count += 1;
	}
	return count;
}

/**
 * A portion's label: USDA's description when it has one, else the amount, the unit and the modifier, such as "1 cup, sliced".
 * A modifier in brackets joins with a space: "1 medium (7 in long)". "Quantity not specified" is kept as USDA wrote it: it is
 * the usual serving when no amount is given, which the food workflow can use (ticket 16).
 */
export function portionLabel(row: Row, units: ReadonlyMap<string, string>): string {
	const description = col(row, "portion_description").trim();
	if (description !== "") return description;
	const unit = units.get(col(row, "measure_unit_id")) ?? "";
	const base = [col(row, "amount").trim(), unit === UNDETERMINED_UNIT ? "" : unit.trim()].filter((part) => part !== "").join(" ");
	const modifier = col(row, "modifier").trim();
	if (modifier === "") return base;
	if (base === "") return modifier;
	return modifier.startsWith("(") ? `${base} ${modifier}` : `${base}, ${modifier}`;
}

function writeMeta(db: DatabaseSync, foods: Record<string, number>): void {
	const insert = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)");
	insert.run("imported_at", new Date().toISOString());
	for (const [name, count] of Object.entries(foods)) insert.run(`foods.${name}`, String(count));
}

/** The folder that holds food.csv: the unpacked folder itself, or one of the folders below it, up to `depth` levels. */
export function findFoodDir(root: string, depth = 3): string {
	const found = searchFoodDir(root, depth);
	if (found === undefined) throw new Error(`No food.csv under ${root}`);
	return found;
}

function searchFoodDir(dir: string, depth: number): string | undefined {
	if (existsSync(join(dir, "food.csv"))) return dir;
	if (depth === 0) return undefined;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const found = searchFoodDir(join(dir, entry.name), depth - 1);
		if (found !== undefined) return found;
	}
	return undefined;
}

function col(row: Row, name: string): string {
	return row[name] ?? "";
}
