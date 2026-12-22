import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { answerOf, choicesOf, type Ask } from "../../../src/workflows/weight/choices.ts";
import { formatKg } from "../../../src/workflows/core/text.ts";

const RANGE: [number, number] = [20, 300];
const YES = CONFIG.weight.yesLabel;
const NO = CONFIG.weight.noLabel;
const NEITHER = CONFIG.weight.neitherLabel;

const body: Ask = { do: "ask", kind: "body", value: 70, kg: 70, why: "model_unsure" };
const change: Ask = { do: "ask", kind: "change", record: 2, kg: 72, why: "model_unsure" };
const remove: Ask = { do: "ask", kind: "remove", record: 3, why: "model_unsure" };
const unit: Ask = { do: "ask", kind: "unit", value: 72, why: "no_unit" };
const which: Ask = { do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" };
const day: Ask = { do: "ask", kind: "day", kg: 74, words: "tomorrow", why: "bad_day" };

describe("choicesOf", () => {
	it("a body, change or remove asks yes or no", () => {
		expect(choicesOf(body)).toEqual([YES, NO]);
		expect(choicesOf(change)).toEqual([YES, NO]);
		expect(choicesOf(remove)).toEqual([YES, NO]);
	});

	it("a unit asks the value in kg or in lb", () => {
		expect(choicesOf(unit)).toEqual(["72 kg", "72 lb"]);
	});

	it("a which asks each kilogram as the person reads it, then neither", () => {
		expect(choicesOf(which)).toEqual(["70.0 kg", "72.0 kg", NEITHER]);
	});
});

describe("a question about a weight on a past day", () => {
	it("yes logs or changes the weight at the day's time; no does nothing", () => {
		const at = "2026-12-14T08:00:00.000Z";
		expect(answerOf({ ...body, at }, YES, RANGE)).toEqual({ do: "log", kg: 70, at });
		expect(answerOf({ ...change, at }, YES, RANGE)).toEqual({ do: "change", record: 2, kg: 72, at });
		expect(answerOf({ ...body, at }, NO, RANGE)).toEqual({ do: "none", why: "answered_no" });
	});

	it("without a day, yes logs or changes with no time of its own", () => {
		expect(answerOf(body, YES, RANGE)).toEqual({ do: "log", kg: 70 });
		expect(answerOf(change, YES, RANGE)).toEqual({ do: "change", record: 2, kg: 72 });
	});
});

describe("a day question", () => {
	it("has yes and no", () => {
		expect(choicesOf(day)).toEqual([YES, NO]);
	});

	it("yes logs the kilograms at the message's time, with no day; no is answered no", () => {
		expect(answerOf(day, YES, RANGE)).toEqual({ do: "log", kg: 74 });
		expect(answerOf(day, NO, RANGE)).toEqual({ do: "none", why: "answered_no" });
	});

	it("a typed answer that is no choice is your comment", () => {
		expect(answerOf(day, "yesterday", RANGE)).toEqual({ do: "none", why: "comment" });
	});
});

describe("answerOf: no answer and a button", () => {
	it("no answer, when none came in time, is none", () => {
		expect(answerOf(body, undefined, RANGE)).toEqual({ do: "none", why: "no_answer" });
	});

	it("body yes logs the kilograms; body no is answered no", () => {
		expect(answerOf(body, YES, RANGE)).toEqual({ do: "log", kg: 70 });
		expect(answerOf(body, NO, RANGE)).toEqual({ do: "none", why: "answered_no" });
	});

	it("change yes changes the record; change no is answered no", () => {
		expect(answerOf(change, YES, RANGE)).toEqual({ do: "change", record: 2, kg: 72 });
		expect(answerOf(change, NO, RANGE)).toEqual({ do: "none", why: "answered_no" });
	});

	it("remove yes removes the record; remove no is answered no", () => {
		expect(answerOf(remove, YES, RANGE)).toEqual({ do: "remove", record: 3 });
		expect(answerOf(remove, NO, RANGE)).toEqual({ do: "none", why: "answered_no" });
	});

	it("a which button logs that kilogram; neither is answered no", () => {
		expect(answerOf(which, "72.0 kg", RANGE)).toEqual({ do: "log", kg: 72 });
		expect(answerOf(which, "70.0 kg", RANGE)).toEqual({ do: "log", kg: 70 });
		expect(answerOf(which, NEITHER, RANGE)).toEqual({ do: "none", why: "answered_no" });
	});

	it("a unit button logs the value in kg or in lb, when it is in range", () => {
		expect(answerOf(unit, "72 kg", RANGE)).toEqual({ do: "log", kg: 72 });
		expect(answerOf(unit, "72 lb", RANGE)).toEqual({ do: "log", kg: 32.7 });
	});

	it("a unit at the edge of the range is logged, and one just past it is out_of_range", () => {
		expect(answerOf({ do: "ask", kind: "unit", value: 44.1, why: "no_unit" }, "44.1 lb", RANGE)).toEqual({ do: "log", kg: 20 });
		expect(answerOf({ do: "ask", kind: "unit", value: 300, why: "no_unit" }, "300 kg", RANGE)).toEqual({ do: "log", kg: 300 });
		expect(answerOf({ do: "ask", kind: "unit", value: 300.1, why: "no_unit" }, "300.1 kg", RANGE)).toEqual({ do: "none", why: "out_of_range" });
	});

	it("a unit that is out of range, in kg or in lb, is none out_of_range", () => {
		expect(answerOf({ do: "ask", kind: "unit", value: 500, why: "no_unit" }, "500 kg", RANGE)).toEqual({ do: "none", why: "out_of_range" });
		expect(answerOf({ do: "ask", kind: "unit", value: 10, why: "no_unit" }, "10 lb", RANGE)).toEqual({ do: "none", why: "out_of_range" });
	});
});

describe("answerOf: typed answers", () => {
	it("is the same as a button when it matches a choice, ignoring case and spaces", () => {
		expect(answerOf(body, `  ${YES.toUpperCase()}  `, RANGE)).toEqual({ do: "log", kg: 70 });
		expect(answerOf(which, "72.0   KG", RANGE)).toEqual({ do: "log", kg: 72 });
	});

	it("72, 72.0 and 72 kg each pick 72 in a which", () => {
		expect(answerOf(which, "72", RANGE)).toEqual({ do: "log", kg: 72 });
		expect(answerOf(which, "72.0", RANGE)).toEqual({ do: "log", kg: 72 });
		expect(answerOf(which, "72 kg", RANGE)).toEqual({ do: "log", kg: 72 });
	});

	it("a number within 0.05 of an option picks it", () => {
		expect(answerOf(which, "70.04", RANGE)).toEqual({ do: "log", kg: 70 });
	});

	it("a number with words around it is a comment, even when it names an option", () => {
		expect(answerOf(which, "70 was yesterday, 72 today", RANGE)).toEqual({ do: "none", why: "comment" });
		expect(answerOf(which, "the 70.04 one", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("words are a comment, even when they spell a choice's letters with a space", () => {
		expect(answerOf(which, "neit her", RANGE)).toEqual({ do: "none", why: "comment" });
		expect(answerOf(which, "the second one", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("a which number that is no option is a comment", () => {
		expect(answerOf(which, "71", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("one unit word alone picks its unit in a unit question", () => {
		expect(answerOf(unit, "lb", RANGE)).toEqual({ do: "log", kg: 32.7 });
		expect(answerOf(unit, "kg", RANGE)).toEqual({ do: "log", kg: 72 });
	});

	it("a unit word inside other words is a comment", () => {
		expect(answerOf(unit, "it was in lb, not kg", RANGE)).toEqual({ do: "none", why: "comment" });
		expect(answerOf(unit, "72 kilos", RANGE)).toEqual({ do: "none", why: "comment" });
		expect(answerOf(unit, "72", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("a yes or no ask answered with anything else is a comment", () => {
		expect(answerOf(body, "maybe", RANGE)).toEqual({ do: "none", why: "comment" });
		expect(answerOf(change, "70 kg", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("a which number must be the whole answer: words before it make a comment", () => {
		expect(answerOf(which, "about 72", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("a which number exactly 0.05 from an option is within it", () => {
		const exact: Ask = { do: "ask", kind: "which", kgs: [0, 72], why: "two_writes" };
		expect(answerOf(exact, "0.05", RANGE)).toEqual({ do: "log", kg: 0 });
	});

	it("an exact choice with spaces inside it still matches", () => {
		expect(answerOf(unit, "72   kg", RANGE)).toEqual({ do: "log", kg: 72 });
	});

	it("a unit word is never a choice for a yes or no question", () => {
		expect(answerOf(body, "lb", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("a single word that is no unit is a comment in a unit question", () => {
		expect(answerOf(unit, "maybe", RANGE)).toEqual({ do: "none", why: "comment" });
	});

	it("formatKg is how a which choice is written", () => {
		expect(choicesOf(which)[0]).toBe(`${formatKg(70)} kg`);
	});

describe("a body or change question with a time (ticket 53)", () => {
	it("yes on a body question with no time logs with no time, not an undefined one", () => {
		expect(answerOf(body, YES, RANGE)).toStrictEqual({ do: "log", kg: 70 });
	});

	it("yes on a body question with a time logs at that time", () => {
		const dated = { ...body, at: "2026-12-14T08:00:00.000Z" };
		expect(answerOf(dated, YES, RANGE)).toStrictEqual({ do: "log", kg: 70, at: "2026-12-14T08:00:00.000Z" });
	});

	it("yes on a change question with no time changes with no time, and with a time at that time", () => {
		expect(answerOf(change, YES, RANGE)).toStrictEqual({ do: "change", record: 2, kg: 72 });
		const dated = { ...change, at: "2026-12-14T08:00:00.000Z" };
		expect(answerOf(dated, YES, RANGE)).toStrictEqual({ do: "change", record: 2, kg: 72, at: "2026-12-14T08:00:00.000Z" });
	});
});
});
