import { describe, expect, it } from "vitest";
import { number, text } from "../../src/store/rows.ts";
import { LABELS, oneOf } from "../../src/store/types.ts";

describe("typed reads of a row", () => {
	it("reads text and numbers, including a bigint as a number", () => {
		const row = { name: "a", n: 2, big: 3n };
		expect(text(row, "name")).toBe("a");
		expect(number(row, "n")).toBe(2);
		expect(number(row, "big")).toBe(3);
	});

	it("refuses another type, a missing column, or no row at all", () => {
		const row = { name: "a", n: 2 };
		expect(() => text(row, "n")).toThrow("is not text");
		expect(() => number(row, "name")).toThrow("is not a number");
		expect(() => text(row, "missing")).toThrow("has no missing column");
		expect(() => text(undefined, "name")).toThrow("has no name column");
	});
});

describe("oneOf", () => {
	it("returns a listed value, and refuses any other", () => {
		expect(oneOf("public", LABELS, "label")).toBe("public");
		expect(() => oneOf("secret", LABELS, "label")).toThrow("label holds a value this code doesn't know");
	});
});
