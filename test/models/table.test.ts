import { describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { scaleFrom, tableFrom } from "../../src/models/table.ts";

const scale = { models: ["haiku", "sonnet", "opus"], efforts: ["low", "medium", "high"] };
const row = {
	side: "claude",
	model: "haiku",
	effort: "low",
	cap: { model: "sonnet", effort: "medium" },
	tools: "web",
	maxTurns: 3,
	maxBudgetUsd: 0.25,
};

describe("the model table", () => {
	it("reads a Mac row and a Claude row, with the Claude row's limits", () => {
		const table = tableFrom({ local: { side: "mac" }, research: row }, scale);
		expect(table.entry("local")).toEqual({ side: "mac" });
		expect(table.entry("research")).toEqual({
			side: "claude",
			model: "haiku",
			effort: "low",
			cap: { model: "sonnet", effort: "medium" },
			tools: "web",
			maxTurns: 3,
			maxBudgetUsd: 0.25,
		});
		expect(table.kinds()).toEqual(["local", "research"]);
	});

	it("refuses an unknown kind", () => {
		expect(() => tableFrom({ local: { side: "mac" } }, scale).entry("plan")).toThrow("no model table row named plan");
	});

	it("stops at start for each kind of bad row", () => {
		const bad: [string, Record<string, unknown>, string][] = [
			["side", { side: "laya" }, "side must be mac or claude"],
			["model", { ...row, model: "gpt" }, "default is not in the scale"],
			["cap", { ...row, cap: { model: "gpt", effort: "low" } }, "cap is not in the scale"],
			["default", { ...row, model: "opus", effort: "low" }, "the default is above its cap"],
			["tools", { ...row, tools: "shell" }, "tools must be none or web"],
			["turns", { ...row, maxTurns: 0 }, "maxTurns must be 1 or more"],
			["budget", { ...row, maxBudgetUsd: 0 }, "maxBudgetUsd must be above 0"],
		];
		for (const [name, bad_row, message] of bad) {
			expect(() => tableFrom({ kind: bad_row }, scale), name).toThrow(message);
		}
	});

	it("refuses a table that is not an object", () => {
		expect(() => tableFrom([], scale)).toThrow("models.table must be an object");
		expect(() => tableFrom({ kind: "x" }, scale)).toThrow("row must be an object");
	});

	it("reads the scale from config, and refuses a missing one", () => {
		expect(scaleFrom({ order: ["a"], efforts: ["b"] })).toEqual({ models: ["a"], efforts: ["b"] });
		expect(() => scaleFrom({ order: ["a"] })).toThrow("needs order and efforts lists");
	});

	it("reads the repo's own table: every row is a Mac or a Claude row (shape only)", () => {
		const table = tableFrom(CONFIG.models.table, scaleFrom(CONFIG.models.claude));
		expect(table.kinds().length).toBeGreaterThan(0);
		for (const kind of table.kinds()) expect(["mac", "claude"]).toContain(table.entry(kind).side);
	});
});
