import { describe, expect, it } from "vitest";
import { keptChoice, queryOf } from "../../../src/workflows/food/match-pick.ts";

describe("the food the model chose from the candidates", () => {
	it("keeps the candidate the model chose, as an index, when the number is one of the candidates", () => {
		expect(keptChoice({ choices: [{ item: 1, choice: 2 }] }, 1, 3)).toBe(1);
		expect(keptChoice({ choices: [{ item: 1, choice: 1 }] }, 1, 3)).toBe(0);
	});

	it("keeps no choice for 0 (none fits), a number past the candidates, a fraction, or an item it was not asked about", () => {
		expect(keptChoice({ choices: [{ item: 1, choice: 0 }] }, 1, 3)).toBeUndefined();
		expect(keptChoice({ choices: [{ item: 1, choice: 4 }] }, 1, 3)).toBeUndefined();
		expect(keptChoice({ choices: [{ item: 1, choice: 1.5 }] }, 1, 3)).toBeUndefined();
		expect(keptChoice({ choices: [{ item: 2, choice: 1 }] }, 1, 3)).toBeUndefined();
	});

	it("keeps no choice when the model gave no answer", () => {
		expect(keptChoice(undefined, 1, 3)).toBeUndefined();
	});

	it("searches for the food, with its state after it when there is one", () => {
		expect(queryOf("egg")).toBe("egg");
		expect(queryOf("egg", "boiled")).toBe("egg boiled");
		expect(queryOf("egg", "")).toBe("egg");
	});
});
