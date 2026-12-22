import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import { fieldsRules } from "../../../../../src/workflows/training/plan/fields/prompts.ts";

describe("the rules the model reads a comment with: they name every field, so the model can answer in names", () => {
	it("every field of the list is named in the rules", () => {
		for (const name of Object.keys(CONFIG.training.brief.fields)) expect(fieldsRules()).toContain(name);
	});
});
