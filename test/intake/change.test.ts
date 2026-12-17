import { describe, expect, it } from "vitest";
import { checkChange } from "../../src/intake/change.ts";
import { kgOf } from "../../src/workflows/weight.ts";

describe("checking the change a model reads in a follow-up to a weight", () => {
	it("a replacement whose value the follow-up writes is kept, in kilograms", () => {
		expect(checkChange({ change: "replace", value: 72, unit: "kg" }, "no, 72.0", true, 70.2)).toEqual({ change: "replace", kg: 72 });
		expect(checkChange({ change: "replace", value: 154, unit: "lb" }, "it was 154 lb", true, 70.2)).toEqual({ change: "replace", kg: 154 * 0.45359237 });
	});

	it("a replacement with a value the follow-up does not write is not a change", () => {
		expect(checkChange({ change: "replace", value: 99, unit: "kg" }, "no, 72.0", true, 70.2)).toEqual({ change: "none", why: "not_in_text" });
	});

	it("a replacement with a value that is not above zero is not a change", () => {
		expect(checkChange({ change: "replace", value: 0, unit: "kg" }, "no, 0", true, 70.2)).toEqual({ change: "none", why: "no_value" });
	});

	it("a replacement with no value is not a change", () => {
		expect(checkChange({ change: "replace", unit: "kg" }, "no", true, 70.2)).toEqual({ change: "none", why: "no_value" });
	});

	it("no unit in the follow-up takes the unit nearest the current weight: kg for 72 at 70.2", () => {
		expect(checkChange({ change: "replace", value: 72 }, "no 72", true, 70.2)).toEqual({ change: "replace", kg: 72 });
	});

	it("no unit in the follow-up takes lb when the value is nearer the current weight in pounds", () => {
		const change = checkChange({ change: "replace", value: 156 }, "no, 156", true, 70.8);
		expect(change).toMatchObject({ change: "replace" });
		expect((change as { kg: number }).kg).toBeCloseTo(70.8, 1);
	});

	it("no unit and a value the same distance from either reading is kg", () => {
		// 72 kg, or 72 lb (32.66 kg): a current weight halfway between the two is an exact tie, and the tie is kg.
		const midway = (72 + kgOf(72, "lb")) / 2;
		expect(checkChange({ change: "replace", value: 72 }, "no 72", true, midway)).toEqual({ change: "replace", kg: 72 });
	});

	it("a unit the follow-up writes is used, even when the model says another", () => {
		expect(checkChange({ change: "replace", value: 156, unit: "lb" }, "no, 156 kg", true, 70.8)).toEqual({ change: "replace", kg: 156 });
		expect(checkChange({ change: "replace", value: 72, unit: "kg" }, "no, 72 lbs", true, 70.8)).toMatchObject({ change: "replace" });
	});

	it("no unit in the follow-up and no current weight is not a change", () => {
		expect(checkChange({ change: "replace", value: 72, unit: "kg" }, "no, 72", true, undefined)).toEqual({ change: "none", why: "no_unit" });
	});

	it("a removal is kept as it is, for a reply to the weight", () => {
		expect(checkChange({ change: "remove" }, "that wasn't me", true, 70.2)).toEqual({ change: "remove" });
	});

	it("a removal from a message only sent soon after the weight is no change", () => {
		expect(checkChange({ change: "remove" }, "no", false, 70.2)).toEqual({ change: "none", why: "remove_needs_reply" });
		expect(checkChange({ change: "replace", value: 72, unit: "kg" }, "no, 72.0", false, 70.2)).toEqual({ change: "replace", kg: 72 });
	});

	it("none from the model, or no reading at all, is no change", () => {
		expect(checkChange({ change: "none" }, "also a banana", true, 70.2)).toEqual({ change: "none", why: "model_none" });
		expect(checkChange(undefined, "no, 72.0", true, 70.2)).toEqual({ change: "none", why: "no_reading" });
	});

	it("a unit written straight after the number counts as written, so the nearest unit is not used", () => {
		expect(checkChange({ change: "replace", value: 156 }, "no, 156kg", true, 70.8)).toEqual({ change: "replace", kg: 156 });
	});
});
