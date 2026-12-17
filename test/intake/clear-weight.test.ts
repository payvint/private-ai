import { describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { isClearWeight } from "../../src/intake/clear-weight.ts";
import { draftOf } from "../../src/intake/draft.ts";

const clear = (text: string) => isClearWeight(text, draftOf(text), CONFIG.weight.clearWords);

describe("the code rule for a clear weight", () => {
	it("passes one weight with only the allowed words around it", () => {
		expect(clear("70.2 kg today")).toBe(true);
		expect(clear("I weighed 72.4 kg this morning.")).toBe(true);
		expect(clear("Weight 165 lb this week.")).toBe(true);
		expect(clear("/weight 75 kg")).toBe(true);
	});

	it("refuses a message with any other word, even when the weight is the only number", () => {
		expect(clear("We will go to the trip and tent weight is 70 kg")).toBe(false);
		expect(clear("The parcel weighs 2 kg.")).toBe(false);
		expect(clear("Weight 75 kg. Breakfast: oats and banana.")).toBe(false);
	});

	it("refuses a second number, a message with no weight, and two weights", () => {
		expect(clear("Weight 75 kg, 2 sets")).toBe(false);
		expect(clear("Weight today")).toBe(false);
		expect(clear("70 kg then 72 kg")).toBe(false);
	});
});
