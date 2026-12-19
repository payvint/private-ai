import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG, DEFAULT_OLLAMA_URL, paths } from "../src/config.ts";

describe("paths", () => {
	it("defaults to your private folder, the outbox in AI_Work, and the local queue", () => {
		const p = paths({}, "/Users/you");
		expect(p.root).toBe("/Users/you/PrivateAI");
		expect(p.data).toBe("/Users/you/PrivateAI/data");
		expect(p.database).toBe("/Users/you/PrivateAI/data/private-ai.db");
		expect(p.tasks).toBe("/Users/you/PrivateAI/data/tasks.db");
		expect(p.backups).toBe("/Users/you/PrivateAI/data/backups");
		expect(p.logs).toBe("/Users/you/PrivateAI/data/logs");
		expect(p.inbox).toBe("/Users/you/PrivateAI/data/inbox");
		expect(p.config).toBe("/Users/you/PrivateAI/config");
		expect(p.outbox).toBe("/Users/you/AI_Work/private-ai-live/outbox");
		expect(p.ollamaUrl).toBe("http://127.0.0.1:11434");
		expect(p.nutrition).toBe("/Users/you/AI_Work/private-ai-live/nutrition.db");
	});

	it("takes the nutrition database from the environment", () => {
		expect(paths({ PRIVATE_AI_NUTRITION: "/tmp/n/nutrition.db" }, "/Users/you").nutrition).toBe("/tmp/n/nutrition.db");
		expect(() => paths({ PRIVATE_AI_NUTRITION: "nutrition.db" }, "/Users/you")).toThrow("PRIVATE_AI_NUTRITION must be an absolute path");
	});

	it("takes the folders and the model URL from the environment", () => {
		const p = paths({ PRIVATE_AI_ROOT: "/tmp/a", PRIVATE_AI_OUTBOX: "/tmp/b", PRIVATE_AI_OLLAMA_URL: "https://127.0.0.1:1" }, "/Users/you");
		expect(p.root).toBe("/tmp/a");
		expect(p.database).toBe("/tmp/a/data/private-ai.db");
		expect(p.outbox).toBe("/tmp/b");
		expect(p.ollamaUrl).toBe("https://127.0.0.1:1");
	});

	it("takes the temporary folder from the environment", () => {
		expect(paths({ PRIVATE_AI_TMP: "/tmp/t" }, "/Users/you").tmp).toBe("/tmp/t");
	});

	it("treats an empty variable as unset", () => {
		const p = paths({ PRIVATE_AI_ROOT: "", PRIVATE_AI_OUTBOX: "", PRIVATE_AI_OLLAMA_URL: "" }, "/Users/you");
		expect(p.root).toBe("/Users/you/PrivateAI");
		expect(p.outbox).toBe("/Users/you/AI_Work/private-ai-live/outbox");
		expect(p.ollamaUrl).toBe(DEFAULT_OLLAMA_URL);
	});

	it("refuses relative folders", () => {
		expect(() => paths({ PRIVATE_AI_ROOT: "PrivateAI" }, "/Users/you")).toThrow("PRIVATE_AI_ROOT must be an absolute path");
		expect(() => paths({ PRIVATE_AI_OUTBOX: "./outbox" }, "/Users/you")).toThrow("PRIVATE_AI_OUTBOX must be an absolute path");
	});

	it("refuses a model URL that isn't http or https", () => {
		for (const value of ["127.0.0.1:11434", "file:///tmp/x", "not a url"]) {
			expect(() => paths({ PRIVATE_AI_OLLAMA_URL: value }, "/Users/you")).toThrow("PRIVATE_AI_OLLAMA_URL must be an http or https URL");
		}
	});

	it("uses your home folder and the process environment when none are given", () => {
		const p = paths();
		expect(p.root).toBe(process.env.PRIVATE_AI_ROOT);
		expect(paths({}).root).toBe(join(homedir(), "PrivateAI"));
	});
});

describe("the test setup", () => {
	it("points every path at a temporary folder, and models at a closed port", () => {
		const p = paths();
		for (const path of [p.root, p.data, p.config, p.outbox, p.nutrition]) {
			expect(path.startsWith(tmpdir())).toBe(true);
			expect(path.startsWith(join(homedir(), "PrivateAI"))).toBe(false);
		}
		expect(p.ollamaUrl).toBe("http://127.0.0.1:9");
	});
});

describe("the nutrition settings", () => {
	it("names the file, three USDA sources, the nutrient ids and the search limit", () => {
		expect(CONFIG.nutrition.file).toBe("nutrition.db");
		expect(CONFIG.nutrition.sources.map((source) => source.name)).toEqual(["foundation", "sr_legacy", "fndds"]);
		expect(CONFIG.nutrition.sources.map((source) => source.dataType)).toEqual(["foundation_food", "sr_legacy_food", "survey_fndds_food"]);
		for (const source of CONFIG.nutrition.sources) expect(source.url.startsWith("https://fdc.nal.usda.gov/")).toBe(true);
		expect(CONFIG.nutrition.nutrients.kcal).toEqual([1008, 2048, 2047]);
		expect(CONFIG.nutrition.nutrients.carbs).toEqual([1005, 1050]);
		expect(CONFIG.nutrition.searchLimit).toBe(5);
	});
});

describe("the answer labels and the still-unsure line", () => {
	it("the weight answers have their labels and line, as non-empty text", () => {
		for (const text of [CONFIG.weight.yesLabel, CONFIG.weight.noLabel, CONFIG.weight.neitherLabel, CONFIG.weight.stillUnsureText]) {
			expect(typeof text).toBe("string");
			expect(text.trim()).not.toBe("");
		}
		expect([CONFIG.weight.yesLabel, CONFIG.weight.noLabel, CONFIG.weight.neitherLabel]).toEqual(["Yes", "No", "Neither"]);
	});
});

describe("the food settings (ticket 16)", () => {
	it("names the reader limits, the units, the number words and the default grams", () => {
		expect(CONFIG.food.reader).toEqual({ meals: 3, plausibleGrams: [1, 2000] });
		expect(CONFIG.food.units.g).toEqual(["g", "gr", "gram", "grams"]);
		expect(CONFIG.food.toBase).toEqual({ kg: 1000, l: 1000 });
		expect(CONFIG.food.mlDensity).toBe(1);
		expect(CONFIG.food.numberWords.half).toBe(0.5);
		expect(CONFIG.food.pieceWords).toEqual(["medium", "large", "small", "whole", "piece"]);
		expect(CONFIG.food.defaultGrams.serving).toBe(150);
		expect(CONFIG.food.ranges).toEqual({ written: 0.05, yours: 0.1, portion: 0.2, usual: 0.3, default: 0.4 });
		expect(CONFIG.food.kcalStep).toBe(10);
	});
});
