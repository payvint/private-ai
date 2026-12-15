import { describe, expect, it } from "vitest";
import { draftOf } from "../../src/intake/draft.ts";

describe("code's draft of a message", () => {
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
