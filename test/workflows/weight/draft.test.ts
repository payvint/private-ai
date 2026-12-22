import { describe, expect, it } from "vitest";
import { draftOf, isWeightTrendAsk, unitWritten } from "../../../src/workflows/weight/draft.ts";

describe("code's draft of a message", () => {
	it.each([
		["70 kg", "kg"],
		["70 kgs", "kg"],
		["70 kilo", "kg"],
		["70 kilos", "kg"],
		["154 lb", "lb"],
		["154 lbs", "lb"],
		["154 pound", "lb"],
		["154 pounds", "lb"],
	])("reads %s as a weight in %s", (text, unit) => {
		expect(draftOf(text).map((draft) => draft.unit)).toEqual([unit]);
	});

	it("keeps every digit of a decimal, with a point or a comma", () => {
		expect(draftOf("70.25 kg").map((draft) => draft.value)).toEqual([70.25]);
		expect(draftOf("70,25 kg").map((draft) => draft.value)).toEqual([70.25]);
	});

	it("reads no weight from a value too large to be a number, or from zero", () => {
		expect(draftOf(`${"9".repeat(400)} kg`)).toEqual([]);
		expect(draftOf("0 kg")).toEqual([]);
	});

	it("reads a weight with its unit", () => {
		expect(draftOf("70.2 kg")).toEqual([{ kind: "weight", value: 70.2, unit: "kg", text: "70.2 kg" }]);
	});

	it("reads a decimal comma, unit words and pounds", () => {
		expect(draftOf("71,4 kilos")).toEqual([{ kind: "weight", value: 71.4, unit: "kg", text: "71,4 kilos" }]);
		expect(draftOf("154 lbs today").map((draft) => draft.unit)).toEqual(["lb"]);
		expect(draftOf("154 pounds").map((draft) => draft.unit)).toEqual(["lb"]);
	});

	it("finds every weight in a message, in order", () => {
		expect(draftOf("was 70 kg, now 69.5kg").map((draft) => draft.value)).toEqual([70, 69.5]);
	});

	it("reads no weight without a unit, or with a value that is not above zero", () => {
		expect(draftOf("weight 70.2")).toEqual([]);
		expect(draftOf("0 kg")).toEqual([]);
	});

	it("does not read a unit inside another word", () => {
		expect(draftOf("I have 2 kgs of rice and 3 kgb")).toEqual([
			{ kind: "weight", value: 2, unit: "kg", text: "2 kgs" },
		]);
	});
});

describe("a question about the weight's trend", () => {
	it("is a question that asks how the weight is going", () => {
		expect(isWeightTrendAsk("how's my weight going?")).toBe(true);
		expect(isWeightTrendAsk("is my weight trend down")).toBe(true);
		expect(isWeightTrendAsk("weight average please")).toBe(true);
	});

	it("is not a weight log, a question without the word weight, or a weight with no question about its trend", () => {
		expect(isWeightTrendAsk("70.2 kg today")).toBe(false);
		expect(isWeightTrendAsk("what is the weather going to be")).toBe(false);
		expect(isWeightTrendAsk("I weigh 70 kg, going well")).toBe(false);
	});
});


describe("the unit a message writes", () => {
	it.each([
		["no, 72 kg", "kg"],
		["no, 72 kgs", "kg"],
		["no, 72 kilo", "kg"],
		["no, 72 kilos", "kg"],
		["no, 156 lb", "lb"],
		["no, 156 lbs", "lb"],
		["no, 156 pound", "lb"],
		["no, 156 pounds", "lb"],
	])("reads the unit word in %s as %s", (text, unit) => {
		expect(unitWritten(text)).toBe(unit);
	});

	it("takes the first unit word when there are two", () => {
		expect(unitWritten("was 156 lb, now 70 kg")).toBe("lb");
		expect(unitWritten("was 70 kg, now 156 lb")).toBe("kg");
	});

	it("is none when the message writes no unit word", () => {
		expect(unitWritten("no, 72")).toBeUndefined();
		expect(unitWritten("that wasn't me")).toBeUndefined();
	});

	it("does not read a unit word inside another word", () => {
		expect(unitWritten("I have 3 kgb")).toBeUndefined();
		expect(unitWritten("a skilos trip")).toBeUndefined();
	});

	it("reads a unit written straight after the number", () => {
		expect(unitWritten("no, 72kg")).toBe("kg");
		expect(unitWritten("no, 156lbs")).toBe("lb");
	});
});
