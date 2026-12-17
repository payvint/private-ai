import { describe, expect, it } from "vitest";
import { checkChange } from "../../src/intake/change.ts";

describe("checking the change a model reads in a follow-up to a weight", () => {
	it("a replacement whose value the follow-up writes is kept, in kilograms", () => {
		expect(checkChange({ change: "replace", value: 72, unit: "kg" }, "no, 72.0", true)).toEqual({ change: "replace", kg: 72 });
		expect(checkChange({ change: "replace", value: 154, unit: "lb" }, "it was 154 lb", true)).toEqual({ change: "replace", kg: 154 * 0.45359237 });
	});

	it("a replacement with a value the follow-up does not write is not a change", () => {
		expect(checkChange({ change: "replace", value: 99, unit: "kg" }, "no, 72.0", true)).toEqual({ change: "none" });
	});

	it("a replacement with no unit, or a value that is not above zero, is not a change", () => {
		expect(checkChange({ change: "replace", value: 72 }, "no, 72.0", true)).toEqual({ change: "none" });
		expect(checkChange({ change: "replace", value: 0, unit: "kg" }, "no, 0", true)).toEqual({ change: "none" });
		expect(checkChange({ change: "replace", unit: "kg" }, "no", true)).toEqual({ change: "none" });
	});

	it("a removal is kept as it is, for a reply to the weight", () => {
		expect(checkChange({ change: "remove" }, "that wasn't me", true)).toEqual({ change: "remove" });
	});

	it("a removal from a message only sent soon after the weight is no change", () => {
		expect(checkChange({ change: "remove" }, "no", false)).toEqual({ change: "none" });
		expect(checkChange({ change: "replace", value: 72, unit: "kg" }, "no, 72.0", false)).toEqual({ change: "replace", kg: 72 });
	});

	it("none, or no reading at all, is no change", () => {
		expect(checkChange({ change: "none" }, "also a banana", true)).toEqual({ change: "none" });
		expect(checkChange(undefined, "no, 72.0", true)).toEqual({ change: "none" });
	});
});
