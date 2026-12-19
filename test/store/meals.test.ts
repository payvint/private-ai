import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	currentMeals,
	foodDefault,
	type MealItem,
	mealOf,
	mealsSince,
	recordMeal,
	setFoodDefault,
	supersedeMeal,
} from "../../src/store/meals.ts";
import { createTask } from "../../src/store/tasks.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

function item(name: string, grams: number, kcal: number | null = grams * 1.5): MealItem {
	return {
		foodId: 1,
		name,
		words: name.toLowerCase(),
		grams,
		lowGrams: grams * 0.95,
		highGrams: grams * 1.05,
		kcal,
		protein: kcal === null ? null : 2,
		fat: kcal === null ? null : 1,
		carbs: kcal === null ? null : 30,
	};
}

describe("the meals you logged (ticket 16): stored once per task, and a correction supersedes the chain", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: ReturnType<typeof testDatabase>["db"];

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
	});

	afterEach(() => {
		scratch.remove();
	});

	it("a meal is stored once per task, its items numbered from 1", () => {
		for (const id of ["t1", "t2"]) createTask(db, { id, plan: {}, at: "2026-12-16T09:00:00.000Z" });
		recordMeal(db, { task: "t1", at: "2026-12-16T12:00:00.000Z", items: [item("Rice", 150), item("Egg", 100)] });
		recordMeal(db, { task: "t1", at: "2026-12-16T12:00:00.000Z", items: [item("Other", 1)] });
		recordMeal(db, { task: "t2", at: "2026-12-16T13:00:00.000Z", items: [] });
		expect(db.prepare("SELECT count(*) AS n FROM meals").get()?.n).toBe(2);
		const meal = mealOf(db, "t1");
		expect(meal?.at).toBe("2026-12-16T12:00:00.000Z");
		expect(meal?.items.map((row) => [row.grams, row.name, row.kcal])).toEqual([
			[150, "Rice", 225],
			[100, "Egg", 150],
		]);
		expect(meal?.items[0]).toMatchObject({ foodId: 1, words: "rice", lowGrams: 142.5, highGrams: 157.5, protein: 2, fat: 1, carbs: 30 });
		expect(db.prepare("SELECT n FROM meal_items WHERE meal_id = (SELECT id FROM meals WHERE task_id = 't1') ORDER BY n").all().map((row) => row.n)).toEqual([1, 2]);
		expect(mealOf(db, "nobody")).toBeUndefined();
	});

	it("a null nutrient stays null, and a meal with a missing nutrient keeps its grams", () => {
		createTask(db, { id: "t1", plan: {}, at: "2026-12-16T09:00:00.000Z" });
		recordMeal(db, { task: "t1", at: "2026-12-16T12:00:00.000Z", items: [item("Mystery", 80, null)] });
		expect(mealOf(db, "t1")?.items[0]).toMatchObject({ grams: 80, kcal: null, protein: null, fat: null, carbs: null });
	});

	it("a replacement is the current meal, and the old one names the task that replaced it", () => {
		for (const id of ["t1", "t2", "t3"]) createTask(db, { id, plan: {}, at: "2026-12-16T09:00:00.000Z" });
		recordMeal(db, { task: "t1", at: "2026-12-16T12:00:00.000Z", items: [item("Rice", 150)] });
		expect(supersedeMeal(db, { by: "t2", mealTask: "t1", replacement: { at: "2026-12-16T12:30:00.000Z", items: [item("Rice", 200)] } })).toBe(true);
		expect(mealOf(db, "t1")?.supersededBy).toBe("t2");
		expect(mealOf(db, "t2")?.items.map((row) => row.grams)).toEqual([200]);
		expect(mealOf(db, "t2")?.at).toBe("2026-12-16T12:30:00.000Z");
		// A correction of the correction walks the chain to t2's meal, so one current meal is left.
		expect(supersedeMeal(db, { by: "t3", mealTask: "t1", replacement: { at: "2026-12-16T12:00:00.000Z", items: [item("Rice", 250)] } })).toBe(true);
		expect(currentMeals(db, 10).map((meal) => meal.task)).toEqual(["t3"]);
	});

	it("a removal ends the chain: the old meal is superseded, nothing replaces it, and a later change returns false", () => {
		for (const id of ["t1", "t2", "t3"]) createTask(db, { id, plan: {}, at: "2026-12-16T09:00:00.000Z" });
		recordMeal(db, { task: "t1", at: "2026-12-16T12:00:00.000Z", items: [item("Rice", 150)] });
		expect(supersedeMeal(db, { by: "t2", mealTask: "t1" })).toBe(true);
		expect(mealOf(db, "t1")?.supersededBy).toBe("t2");
		expect(mealOf(db, "t2")).toBeUndefined();
		expect(currentMeals(db, 10)).toEqual([]);
		expect(supersedeMeal(db, { by: "t3", mealTask: "t1", replacement: { at: "2026-12-16T12:00:00.000Z", items: [item("Rice", 1)] } })).toBe(false);
		expect(db.prepare("SELECT count(*) AS n FROM meals").get()?.n).toBe(1);
	});

	it("currentMeals lists the meals nobody superseded, newest first by the time eaten; mealsSince takes a day, oldest first", () => {
		for (const id of ["t1", "t2", "t3", "t4"]) createTask(db, { id, plan: {}, at: "2026-12-16T09:00:00.000Z" });
		recordMeal(db, { task: "t1", at: "2026-12-16T08:00:00.000Z", items: [item("Oats", 60)] });
		recordMeal(db, { task: "t2", at: "2026-12-16T13:00:00.000Z", items: [item("Rice", 150)] });
		recordMeal(db, { task: "t3", at: "2026-12-15T19:00:00.000Z", items: [item("Pasta", 180)] });
		recordMeal(db, { task: "t4", at: "2026-12-16T13:00:00.000Z", items: [item("Banana", 120)] });
		supersedeMeal(db, { by: "t5", mealTask: "t1", replacement: { at: "2026-12-16T08:00:00.000Z", items: [item("Oats", 70)] } });
		expect(currentMeals(db, 10).map((meal) => meal.task)).toEqual(["t4", "t2", "t5", "t3"]);
		expect(currentMeals(db, 2).map((meal) => meal.task)).toEqual(["t4", "t2"]);
		expect(mealsSince(db, "2026-12-16T00:00:00.000Z").map((meal) => meal.task)).toEqual(["t5", "t2", "t4"]);
	});

	it("a food default is set once per food and replaced on a new set", () => {
		expect(foodDefault(db, 7)).toBeUndefined();
		setFoodDefault(db, { foodId: 7, grams: 120, at: "2026-12-16T09:00:00.000Z" });
		expect(foodDefault(db, 7)).toBe(120);
		setFoodDefault(db, { foodId: 7, grams: 90, at: "2026-12-16T10:00:00.000Z" });
		expect(foodDefault(db, 7)).toBe(90);
		expect(db.prepare("SELECT count(*) AS n FROM food_defaults").get()?.n).toBe(1);
	});
});
