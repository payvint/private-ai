import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import { allFields, applyReading, commentsStop, describeFields, fieldQuestion, inConfigOrder } from "../../../../../src/workflows/training/plan/fields/set.ts";

const ALL = Object.keys(CONFIG.training.brief.fields);

describe("the fields Claude may see: the list, its words, and a reading of a comment on it (ticket 19)", () => {
	it("the fields are the ones config names, in config's order, and each has words for its question", () => {
		expect(allFields()).toEqual(ALL);
		for (const name of ALL) expect(fieldQuestion(name)).toContain(CONFIG.training.brief.fields[name as keyof typeof CONFIG.training.brief.fields].description);
	});

	it("the setting shows the words of its fields, joined, and nothing when none is allowed", () => {
		expect(describeFields(["goal", "trend"])).toBe("goal time, fitness trend, as one word");
		expect(describeFields([])).toBe(CONFIG.training.brief.texts.fieldsNone);
	});

	it("a set of names is put back in config's order, whatever order it came in, with no name twice", () => {
		expect(inConfigOrder(["trend", "goal", "trend"])).toEqual(["goal", "trend"]);
	});

	it("a reading turns the named fields on or off from the baseline, and keeps config's order", () => {
		expect(applyReading(["goal", "trend"], { on: ["paces"], off: ["goal"] })).toEqual(["paces", "trend"]);
		expect(applyReading([], { on: ["level", "goal"], off: [] })).toEqual(["goal", "level"]);
		expect(applyReading(["goal"], { on: [], off: ["goal"] })).toEqual([]);
	});

	it("a field both turned on and off ends off (U): the off is read last", () => {
		expect(applyReading(["goal"], { on: ["trend"], off: ["trend"] })).toEqual(["goal"]);
	});

	it("a reading that names a field outside the list is refused whole: undefined, so nothing changes", () => {
		expect(applyReading(["goal"], { on: ["heart rate"], off: [] })).toBeUndefined();
		expect(applyReading(["goal"], { on: ["goal"], off: ["cadence"] })).toBeUndefined();
	});

	it("the second comment on the setting gets no question: comments stop at the configured limit", () => {
		expect(commentsStop(1)).toBe(false);
		expect(commentsStop(CONFIG.training.brief.commentLimit)).toBe(true);
	});
});
