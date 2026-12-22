import { describe, expect, it } from "vitest";
import { median } from "../../../src/workflows/training/median.ts";

describe("median: the middle value, or the mean of the two middle ones", () => {
	it("no values have no median", () => {
		expect(median([])).toBeUndefined();
	});

	it("one value is its own median", () => {
		expect(median([5])).toBe(5);
	});

	it("an odd count takes the middle value, whatever the order", () => {
		expect(median([3, 1, 2])).toBe(2);
		expect(median([9, 1, 5, 7, 3])).toBe(5);
	});

	it("an even count takes the mean of the two middle values", () => {
		expect(median([4, 1, 3, 2])).toBe(2.5);
		expect(median([1, 100])).toBe(50.5);
	});

	it("the values it is given are not reordered", () => {
		const values = [3, 1, 2];
		median(values);
		expect(values).toEqual([3, 1, 2]);
	});
});
