import { describe, expect, it } from "vitest";
import { verdictOf, wordsOf } from "../../src/intake/route.ts";
import type { Route } from "../../src/intake/reading-schema.ts";

const p = (kind: string, text: string) => ({ kind, text }) as Route["parts"][number];
const sure = (...parts: Route["parts"]): Route => ({ sure: true, parts, alternatives: [] });
const unsure = (first: Route["parts"], second: Route["parts"]): Route => ({
	sure: false,
	parts: [],
	alternatives: [
		{ label: "first", parts: first },
		{ label: "second", parts: second },
	],
});

describe("the router's answer, checked by code", () => {
	it("a sure answer is split into its parts, each kept as the router gave it", () => {
		expect(verdictOf(sure(p("weight", "70.2 kg"), p("food", "rice")), false)).toEqual({
			status: "split",
			parts: [p("weight", "70.2 kg"), p("food", "rice")],
		});
	});

	it("a sure answer with no parts fails", () => {
		expect(verdictOf(sure(), false)).toEqual({ status: "failed", reason: "no parts" });
	});

	it("an answer part is only allowed while a question is open", () => {
		expect(verdictOf(sure(p("answer", "no")), true)).toEqual({ status: "split", parts: [p("answer", "no")] });
		expect(verdictOf(sure(p("answer", "no")), false)).toEqual({ status: "failed", reason: "an answer with no open question" });
	});

	it("an answer part among other parts is still an answer part: it needs an open question", () => {
		expect(verdictOf(sure(p("food", "rice"), p("answer", "no")), false)).toEqual({ status: "failed", reason: "an answer with no open question" });
	});

	it("an unsure answer asks with its two splits, labelled", () => {
		expect(verdictOf(unsure([p("food", "eggs")], [p("question or request", "enough?")]), false)).toEqual({
			status: "ask",
			labels: ["first", "second"],
			readings: [[p("food", "eggs")], [p("question or request", "enough?")]],
		});
	});

	it("an unsure answer must have exactly two alternatives, each with parts, and no answer part with no question open", () => {
		expect(verdictOf({ sure: false, parts: [], alternatives: [{ label: "only", parts: [p("food", "eggs")] }] }, false)).toEqual({
			status: "failed",
			reason: "not two alternatives",
		});
		expect(verdictOf(unsure([], [p("food", "eggs")]), false)).toEqual({ status: "failed", reason: "no parts" });
		expect(verdictOf(unsure([p("answer", "no")], [p("food", "eggs")]), false)).toEqual({
			status: "failed",
			reason: "an answer with no open question",
		});
		expect(verdictOf(unsure([p("answer", "no")], [p("food", "eggs")]), true)).toMatchObject({ status: "ask" });
	});
});

describe("the words a weight reader is given", () => {
	it("a part's text that is in the message is the part's text, whatever the case and spacing", () => {
		expect(wordsOf("I weigh   70.2 KG today", "70.2 kg")).toBe("70.2 kg");
	});

	it("a part's text that is not in the message gives the whole message", () => {
		expect(wordsOf("I weigh 70.2 kg", "seventy kilos")).toBe("I weigh 70.2 kg");
	});

	it("the spaces of a message and of a part are compared as single spaces: a split word is not the part's words", () => {
		expect(wordsOf("1 20 kg", "120 kg")).toBe("1 20 kg");
		expect(wordsOf("I weigh 70.2  kg today", "70.2 kg")).toBe("70.2 kg");
	});

	it("an empty part's text gives the whole message", () => {
		expect(wordsOf("I weigh 70.2 kg", "   ")).toBe("I weigh 70.2 kg");
	});
});
