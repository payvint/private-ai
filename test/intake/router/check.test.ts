import { describe, expect, it } from "vitest";
import { verdictOf, wordsOf } from "../../../src/intake/router/check.ts";
import type { Route } from "../../../src/intake/router/schema.ts";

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

describe("the router's sure answer, checked by code", () => {
	const message = "70.2 kg and rice";

	it("a sure answer is split into its parts, each kept as the router gave it", () => {
		expect(verdictOf(sure(p("weight", "70.2 kg"), p("food", "rice")), false, message)).toEqual({
			status: "split",
			parts: [p("weight", "70.2 kg"), p("food", "rice")],
		});
	});

	it("a sure answer with no parts fails", () => {
		expect(verdictOf(sure(), false, message)).toEqual({ status: "failed", reason: "no parts" });
	});

	it("an answer part is only allowed while a question is open", () => {
		expect(verdictOf(sure(p("answer", "no")), true, "no")).toEqual({ status: "split", parts: [p("answer", "no")] });
		expect(verdictOf(sure(p("answer", "no")), false, "no")).toEqual({ status: "failed", reason: "an answer with no open question" });
	});

	it("an answer part among other parts is still an answer part: it needs an open question", () => {
		expect(verdictOf(sure(p("food", "rice"), p("answer", "no")), false, "rice no")).toEqual({
			status: "failed",
			reason: "an answer with no open question",
		});
	});

	it("when some parts are copied from the message, the parts that are not are dropped", () => {
		expect(verdictOf(sure(p("weight", "I weigh 80 kg"), p("weight", "sorry, 82")), false, "sorry, 82")).toEqual({
			status: "split",
			parts: [p("weight", "sorry, 82")],
		});
	});

	it("when no part is copied from the message, all the parts are kept", () => {
		expect(verdictOf(sure(p("food", "rice")), false, "hello")).toEqual({ status: "split", parts: [p("food", "rice")] });
	});

	it("a part whose text is empty is not copied", () => {
		expect(verdictOf(sure(p("food", " "), p("food", "rice")), false, "rice")).toEqual({ status: "split", parts: [p("food", "rice")] });
	});

	it("parts with the same kind and the same words are kept once, the first", () => {
		expect(verdictOf(sure(p("food", "rice"), p("food", " RICE "), p("training", "rice")), false, "rice")).toEqual({
			status: "split",
			parts: [p("food", "rice"), p("training", "rice")],
		});
	});
});

describe("the router's not-sure answer, checked by code", () => {
	it("an unsure answer asks with its two readings, labelled", () => {
		expect(verdictOf(unsure([p("food", "eggs")], [p("question or request", "enough?")]), false, "eggs enough?")).toEqual({
			status: "ask",
			labels: ["first", "second"],
			readings: [[p("food", "eggs")], [p("question or request", "enough?")]],
		});
	});

	it("an unsure answer must have exactly two alternatives, checked before any are dropped", () => {
		expect(verdictOf({ sure: false, parts: [], alternatives: [{ label: "only", parts: [p("food", "eggs")] }] }, false, "eggs")).toEqual({
			status: "failed",
			reason: "not two alternatives",
		});
		expect(
			verdictOf(
				{ sure: false, parts: [], alternatives: [{ label: "only", parts: [p("food", "invented")] }] },
				false,
				"eggs",
			),
		).toEqual({ status: "failed", reason: "not two alternatives" });
	});

	it("an alternative with no parts is dropped, and one left is the reading", () => {
		expect(verdictOf(unsure([], [p("food", "eggs")]), false, "eggs")).toEqual({ status: "split", parts: [p("food", "eggs")] });
	});

	it("an alternative with a part that is not copied from the message is dropped, and one left is the reading", () => {
		expect(verdictOf(unsure([p("weight", "70 kg")], [p("question or request", "45 kg a good weight")]), false, "Is 45 kg a good weight?")).toEqual({
			status: "split",
			parts: [p("question or request", "45 kg a good weight")],
		});
	});

	it("when no alternative is copied from the message, it fails", () => {
		expect(verdictOf(unsure([p("weight", "70 kg")], [p("feedback", "No recent weight data.")]), false, "How is my weight?")).toEqual({
			status: "failed",
			reason: "no alternative copied from the message",
		});
	});

	it("two alternatives with the same reading, in any order, split with the first", () => {
		const message = "rice eggs";
		expect(verdictOf(unsure([p("food", "rice"), p("question or request", "eggs")], [p("question or request", "eggs"), p("food", "rice")]), false, message)).toEqual({
			status: "split",
			parts: [p("food", "rice"), p("question or request", "eggs")],
		});
	});

	it("a duplicate part inside an alternative is dropped before the readings are compared", () => {
		expect(verdictOf(unsure([p("food", "rice"), p("food", "rice")], [p("training", "rice")]), false, "rice")).toMatchObject({
			status: "ask",
			readings: [[p("food", "rice")], [p("training", "rice")]],
		});
	});

	it("an answer part with no open question fails, and with an open question asks", () => {
		expect(verdictOf(unsure([p("answer", "no")], [p("food", "eggs")]), false, "no eggs")).toEqual({
			status: "failed",
			reason: "an answer with no open question",
		});
		expect(verdictOf(unsure([p("answer", "no")], [p("food", "eggs")]), true, "no eggs")).toMatchObject({ status: "ask" });
	});

	it("two alternatives with the same label get their parts as labels: kind and text, joined", () => {
		const route: Route = {
			sure: false,
			parts: [],
			alternatives: [
				{ label: "Same", parts: [p("food", "rice")] },
				{ label: "same ", parts: [p("question or request", "eggs")] },
			],
		};
		expect(verdictOf(route, false, "rice eggs")).toEqual({
			status: "ask",
			labels: ["food: rice", "question or request: eggs"],
			readings: [[p("food", "rice")], [p("question or request", "eggs")]],
		});
	});

	it("two alternatives are the same reading only when they have the same parts, not when one has more", () => {
		const route: Route = {
			sure: false,
			parts: [],
			alternatives: [
				{ label: "a", parts: [p("food", "rice")] },
				{ label: "b", parts: [p("food", "rice"), p("question or request", "eggs")] },
			],
		};
		expect(verdictOf(route, false, "rice eggs")).toMatchObject({ status: "ask" });
	});

	it("two alternatives that share one part are not the same reading", () => {
		const route: Route = {
			sure: false,
			parts: [],
			alternatives: [
				{ label: "a", parts: [p("food", "rice"), p("question or request", "eggs")] },
				{ label: "b", parts: [p("food", "rice"), p("training", "eggs")] },
			],
		};
		expect(verdictOf(route, false, "rice eggs")).toMatchObject({ status: "ask" });
	});

	it("an alternative with a part that is not copied is dropped, even when another part of it is copied", () => {
		const route: Route = {
			sure: false,
			parts: [],
			alternatives: [
				{ label: "a", parts: [p("food", "rice"), p("food", "invented")] },
				{ label: "b", parts: [p("training", "rice")] },
			],
		};
		expect(verdictOf(route, false, "rice")).toEqual({ status: "split", parts: [p("training", "rice")] });
	});

	it("the label made from two parts joins them with a plus sign", () => {
		const route: Route = {
			sure: false,
			parts: [],
			alternatives: [
				{ label: "Same", parts: [p("food", "rice"), p("question or request", "eggs")] },
				{ label: "Same", parts: [p("training", "rice")] },
			],
		};
		expect(verdictOf(route, false, "rice eggs")).toEqual({
			status: "ask",
			labels: ["food: rice + question or request: eggs", "training: rice"],
			readings: [[p("food", "rice"), p("question or request", "eggs")], [p("training", "rice")]],
		});
	});

	it("a label made from parts is cut to 60 characters", () => {
		const long = "a".repeat(80);
		const route: Route = {
			sure: false,
			parts: [],
			alternatives: [
				{ label: "Same", parts: [p("food", long)] },
				{ label: "Same", parts: [p("training", "rice")] },
			],
		};
		const verdict = verdictOf(route, false, `${long} rice`);
		expect(verdict).toMatchObject({ status: "ask" });
		if (verdict.status === "ask") expect(verdict.labels[0]).toBe(`food: ${long}`.slice(0, 60));
	});
});

describe("the router's answer with no alternatives key", () => {
	it("a sure answer with no alternatives key splits", () => {
		const route = { sure: true, parts: [p("food", "rice")] } as unknown as Route;
		expect(verdictOf(route, false, "rice")).toEqual({ status: "split", parts: [p("food", "rice")] });
	});

	it("an unsure answer with no alternatives key fails with not two alternatives", () => {
		const route = { sure: false, parts: [] } as unknown as Route;
		expect(verdictOf(route, false, "rice")).toEqual({ status: "failed", reason: "not two alternatives" });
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
