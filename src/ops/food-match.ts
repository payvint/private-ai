/**
 * The food match (ticket 16, round 2a): for each item to log or add, the foods of the food list that its words may mean. One candidate
 * is the food; several are one local model call for all of them, and code keeps the model's choice only when it is one of the
 * candidates shown (intake/food-match.ts). No nutrition file means no match, and the output says so.
 */
import type { DatabaseSync } from "node:sqlite";
import { buildContext } from "../context/builder.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { FoundFood, Match } from "../intake/food-build.ts";
import type { FoodChecked } from "../intake/food-check.ts";
import { keptChoice, queryOf } from "../intake/food-match.ts";
import { FOOD_MATCH, type FoodModelMatch } from "../intake/food-schema.ts";
import { type Food, searchFoods } from "../ops/nutrition/search.ts";
import { localStep, type WorkflowDeps } from "../workflows/deps.ts";
import { MATCH_GOAL, MATCH_RULES } from "./food-prompts.ts";
import { op } from "./food-reader.ts";

/** The items that need a food: a log or an add. */
function needsFood(item: FoodChecked): item is Extract<FoodChecked, { do: "log" | "add" }> {
	return item.do === "log" || item.do === "add";
}

/** The candidates for an item, as the match gives them: the food list's foods for its words. */
function candidatesOf(nutrition: DatabaseSync, item: Extract<FoodChecked, { do: "log" | "add" }>): Food[] {
	return searchFoods(nutrition, queryOf(item.food, item.state));
}

/** A food the match found, as the writes read it. */
function foundOf(food: Food): FoundFood {
	return { foodId: food.id, name: food.name, per100g: food.per100g, portions: food.portions };
}

/** An item that needs the model to choose: its number (index + 1), its food, its state, its quote and the candidates. */
interface Ambiguous {
	index: number;
	food: string;
	state?: string;
	/** The model's quote from the words: what the person wrote for this item. */
	quote: string;
	candidates: Food[];
}

/** The lines the model reads for the ambiguous items: each item's food and words, then its candidates, numbered from 1. */
function choicesText(items: readonly Ambiguous[]): string {
	return items
		.map((item) => {
			const food = item.state === undefined || item.state === "" ? item.food : `${item.food} (${item.state})`;
			return [`Item ${item.index + 1}: ${food}, from "${item.quote}"`, ...item.candidates.map((candidate, at) => `  ${at + 1}. ${candidate.name}`)].join("\n");
		})
		.join("\n\n");
}

/** One local model call that chooses the candidate of each ambiguous item. Undefined when it gave no answer. */
async function chooseOf(deps: WorkflowDeps, context: OpContext, ambiguous: readonly Ambiguous[]): Promise<FoodModelMatch | undefined> {
	const built = buildContext({
		moment: "start",
		rules: MATCH_RULES,
		tools: "No tools.",
		needs: "",
		lessons: [],
		message: choicesText(ambiguous),
		goal: MATCH_GOAL,
	});
	return (await localStep(deps, context.task, context.step, built, FOOD_MATCH)) as FoodModelMatch | undefined;
}

/** The match of each checked item: a food, not found, or null for an action that needs no food. */
export function matchesOf(deps: WorkflowDeps, context: OpContext, checked: readonly FoodChecked[], nutrition: DatabaseSync): Promise<Match[]> {
	return matchWith(checked, nutrition, (ambiguous) => chooseOf(deps, context, ambiguous));
}

/** The matches, with the choose step given as a function (so a test can give a model's answer). */
export async function matchWith(
	checked: readonly FoodChecked[],
	nutrition: DatabaseSync,
	choose: (ambiguous: readonly Ambiguous[]) => Promise<FoodModelMatch | undefined>,
): Promise<Match[]> {
	const matches: Match[] = checked.map((): Match => null);
	const ambiguous: Ambiguous[] = [];
	checked.forEach((item, index) => {
		if (!needsFood(item)) return;
		const candidates = candidatesOf(nutrition, item);
		const [only] = candidates;
		if (only === undefined) matches[index] = { notFound: true };
		else if (candidates.length === 1) matches[index] = foundOf(only);
		else ambiguous.push({ index, food: item.food, ...(item.state === undefined ? {} : { state: item.state }), quote: item.quote, candidates });
	});
	if (ambiguous.length === 0) return matches;
	const model = await choose(ambiguous);
	for (const item of ambiguous) {
		const at = keptChoice(model, item.index + 1, item.candidates.length);
		const food = at === undefined ? undefined : item.candidates[at];
		matches[item.index] = food === undefined ? { notFound: true } : foundOf(food);
	}
	return matches;
}

/** The match op: the foods for each log and add, and whether there is no food list at all. */
export function matchOp(deps: WorkflowDeps): Op {
	return op({
		name: "food.match",
		label: "finding your foods",
		inputs: { checked: "private" },
		outputs: { matches: "private", noDatabase: "private" },
		run: async (context, inputs) => {
			const checked = inputs.checked as FoodChecked[];
			const nutrition = deps.nutrition?.();
			if (nutrition === undefined) return { matches: checked.map(() => null), noDatabase: true };
			const matches = await matchesOf(deps, context, checked, nutrition);
			return { matches, noDatabase: false };
		},
	});
}
