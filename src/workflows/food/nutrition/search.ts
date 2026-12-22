import { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../../../config.ts";
import { number, type Row, text } from "../../../store/rows.ts";
import { type Rankable, queryWords, rankFoods, usualName } from "./rank.ts";

/** A food from nutrition.db: its values per 100 g (null where USDA gives none) and its portions in grams. */
export interface Food {
	id: number;
	name: string;
	source: string;
	per100g: { kcal: number | null; protein: number | null; fat: number | null; carbs: number | null; fiber: number | null };
	portions: Array<{ label: string; grams: number }>;
}

/** Opens nutrition.db read-only, so a search can never change it. */
export function openNutrition(path: string): DatabaseSync {
	return new DatabaseSync(path, { readOnly: true });
}

/**
 * The foods whose names match the query, best first (ranking in rank.ts). Synonyms replace words first. Every word must match
 * the name; if none does, any word may. The candidates are the best BM25 matches, up to config's `candidates`, and the
 * ranking picks the first `limit` of them.
 */
export function searchFoods(db: DatabaseSync, name: string, limit: number = CONFIG.nutrition.searchLimit): Food[] {
	const sources = CONFIG.nutrition.sources.map((source) => source.name);
	const usual = usualName(name, CONFIG.nutrition.usual, CONFIG.nutrition.neutralWords, CONFIG.nutrition.usualAlike);
	const usualFood = usual === undefined ? undefined : findUsual(db, usual, sources);
	if (usualFood !== undefined) return [usualFood];
	const query = queryWords(name, CONFIG.nutrition.synonyms);
	if (query.length === 0) return [];
	const all = findCandidates(db, query.map(quote).join(" "));
	const found = all.length > 0 || query.length === 1 ? all : findCandidates(db, query.map(quote).join(" OR "));
	return rankFoods(found, query, CONFIG.nutrition.neutralWords, sources)
		.slice(0, limit)
		.map((candidate) => toFood(db, candidate.row));
}

/** The food with exactly this name: the first by source order, then by id. Undefined when the list has no food of that name. */
function findUsual(db: DatabaseSync, name: string, sources: readonly string[]): Food | undefined {
	const place = (row: Row): number => {
		const index = sources.indexOf(text(row, "source"));
		return index === -1 ? sources.length : index;
	};
	const rows = db.prepare("SELECT id, name, source, kcal, protein, fat, carbs, fiber FROM foods WHERE name = ?").all(name);
	const first = [...rows].sort((a, b) => place(a) - place(b) || number(a, "id") - number(b, "id"))[0];
	return first === undefined ? undefined : toFood(db, first);
}

function quote(word: string): string {
	return `"${word.replaceAll('"', '""')}"`;
}

interface Candidate extends Rankable {
	row: Row;
}

function findCandidates(db: DatabaseSync, match: string): Candidate[] {
	const rows = db
		.prepare(
			`SELECT foods.id, foods.name, foods.source, foods.kcal, foods.protein, foods.fat, foods.carbs, foods.fiber
       FROM foods_fts JOIN foods ON foods.id = foods_fts.rowid
       WHERE foods_fts MATCH ?
       ORDER BY bm25(foods_fts), foods.id
       LIMIT ?`,
		)
		.all(match, CONFIG.nutrition.candidates);
	return rows.map((row) => ({ id: number(row, "id"), name: text(row, "name"), source: text(row, "source"), kcal: nullableNumber(row, "kcal"), row }));
}

function toFood(db: DatabaseSync, row: Row): Food {
	const id = number(row, "id");
	const portions = db
		.prepare("SELECT label, grams FROM portions WHERE food_id = ? ORDER BY rowid")
		.all(id)
		.map((portion) => ({ label: text(portion, "label"), grams: number(portion, "grams") }));
	return {
		id,
		name: text(row, "name"),
		source: text(row, "source"),
		per100g: {
			kcal: nullableNumber(row, "kcal"),
			protein: nullableNumber(row, "protein"),
			fat: nullableNumber(row, "fat"),
			carbs: nullableNumber(row, "carbs"),
			fiber: nullableNumber(row, "fiber"),
		},
		portions,
	};
}

function nullableNumber(row: Row, column: string): number | null {
	return row[column] === null ? null : number(row, column);
}

/** The food with this ID, with its values and portions as searchFoods gives them, or undefined when the database has no such food. */
export function foodById(db: DatabaseSync, id: number): Food | undefined {
	const row = db.prepare("SELECT id, name, source, kcal, protein, fat, carbs, fiber FROM foods WHERE id = ?").get(id);
	return row === undefined ? undefined : toFood(db, row);
}
