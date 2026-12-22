import { describe, expect, it } from "vitest";
import { checkWorkflows, ROUTE, ROUTE_KINDS, WORKFLOWS } from "../../../src/intake/router/schema.ts";
import { checkAgainst } from "../../../src/models/schema.ts";
import { routeRules } from "../../../src/intake/router/prompts.ts";

const w = (kind: string, description = "does a thing") => ({ kind, description });

describe("the workflows from config, checked by code", () => {
	it("a list of known kinds with descriptions is given back typed, in the same order", () => {
		expect(checkWorkflows([w("weight", "a weight"), w("food")])).toEqual([w("weight", "a weight"), w("food")]);
	});

	it("an empty list fails", () => {
		expect(() => checkWorkflows([])).toThrow(/empty/);
	});

	it("a kind that code cannot run fails, naming the kind", () => {
		expect(() => checkWorkflows([w("weight"), w("sleep")])).toThrow(/sleep/);
	});

	it("a kind that appears twice fails, naming the kind", () => {
		expect(() => checkWorkflows([w("weight"), w("food"), w("food", "again")])).toThrow(/food/);
	});

	it("an empty description fails, naming the kind", () => {
		expect(() => checkWorkflows([w("weight"), w("food", "   ")])).toThrow(/food/);
	});

	it("the route kinds are the configured kinds in config order, then answer; the config's workflows are checked at start", () => {
		expect(ROUTE_KINDS).toEqual(["weight", "food", "training", "training plan", "feedback", "question or request", "answer"]);
		expect(WORKFLOWS.map((workflow) => workflow.kind)).toEqual(ROUTE_KINDS.slice(0, -1));
	});
});

describe("the router's rules list every configured workflow", () => {
	it("each workflow's kind and description are in the rules, and answer is listed last", () => {
		const rules = routeRules([
			{ kind: "weight", description: "a weight of the person" },
			{ kind: "food", description: "a meal" },
		]);
		expect(rules).toContain("- weight: a weight of the person");
		expect(rules).toContain("- food: a meal");
		expect(rules).toContain("- answer:");
		expect(rules.indexOf("- weight:")).toBeLessThan(rules.indexOf("- food:"));
	});
});

describe("the router's answer schema", () => {
	it("a sure answer with no alternatives key is accepted", () => {
		expect(checkAgainst(ROUTE, { sure: true, parts: [{ kind: "food", text: "rice" }] }).ok).toBe(true);
	});

	it("a not-sure answer with no alternatives key is accepted by the schema, and code refuses it later", () => {
		expect(checkAgainst(ROUTE, { sure: false, parts: [] }).ok).toBe(true);
	});

	it("a part with a kind that is not a route kind is refused", () => {
		expect(checkAgainst(ROUTE, { sure: true, parts: [{ kind: "sleep", text: "rice" }] }).ok).toBe(false);
	});
});
