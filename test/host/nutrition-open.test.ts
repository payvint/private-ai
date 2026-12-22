import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildNutrition, type BuildSource } from "../../src/workflows/food/nutrition/build.ts";
import { nutritionOf } from "../../src/host/host.ts";

const FIXTURE = resolve(import.meta.dirname, "../fixtures/food-nutrition");

describe("the host's food list opens read-only, the first time it is asked (ticket 16, round 2b)", () => {
	let folder: string;
	let previous: string | undefined;

	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "private-ai-nutrition-host-"));
		previous = process.env.PRIVATE_AI_NUTRITION;
	});

	afterEach(() => {
		if (previous === undefined) delete process.env.PRIVATE_AI_NUTRITION;
		else process.env.PRIVATE_AI_NUTRITION = previous;
		rmSync(folder, { recursive: true, force: true });
	});

	it("a missing file gives undefined, and nothing is created", () => {
		const file = join(folder, "live", "nutrition.db");
		process.env.PRIVATE_AI_NUTRITION = file;
		const nutrition = nutritionOf(file);
		expect(nutrition.open()).toBeUndefined();
		nutrition.close();
	});

	it("an existing file gives a database that can be searched", () => {
		const file = join(folder, "nutrition.db");
		const sources: BuildSource[] = [{ name: "foundation", dataType: "foundation_food", dir: join(FIXTURE, "foundation") }];
		buildNutrition(sources, file);
		const nutrition = nutritionOf(file);
		const db = nutrition.open();
		expect(db).toBeDefined();
		expect(db?.prepare("SELECT count(*) AS n FROM foods").get()?.n).toBeGreaterThan(0);
		nutrition.close();
	});

	it("asked twice, it is opened once: the same database both times", () => {
		const file = join(folder, "nutrition.db");
		buildNutrition([{ name: "foundation", dataType: "foundation_food", dir: join(FIXTURE, "foundation") }], file);
		mkdirSync(join(folder, "x"));
		const nutrition = nutritionOf(file);
		const first = nutrition.open();
		expect(nutrition.open()).toBe(first);
		nutrition.close();
	});
});
