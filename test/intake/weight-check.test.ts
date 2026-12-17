import { describe, expect, it } from "vitest";
import { type CheckFacts, checkAction, checkActions } from "../../src/intake/weight-check.ts";
import type { ModelAction } from "../../src/intake/weight-schema.ts";

/** Facts for a message: your texts, two weights shown (1 and 2), the newest at 70.2 kg, and the plausible range. */
function facts(over: Partial<CheckFacts> = {}): CheckFacts {
	return {
		texts: ["no 72", "my weight is 70.2 kg, and 72kg"],
		records: { 1: 70.2, 2: 68 },
		newestKg: 70.2,
		hints: [],
		range: [20, 300],
		...over,
	};
}

const act = (fields: Partial<ModelAction> & Pick<ModelAction, "action" | "quote">): ModelAction => fields as ModelAction;

describe("a log of a weight", () => {
	it("stores the value in the unit the quote writes", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "72kg" }), facts())).toEqual({ do: "log", kg: 72 });
		expect(checkAction(act({ action: "log", value: 156, quote: "156 lb" }), facts({ texts: ["156 lb"] }))).toEqual({ do: "log", kg: 156 * 0.45359237 });
	});

	it("matches the quote to your words, ignoring case and extra spaces", () => {
		expect(checkAction(act({ action: "log", value: 70.2, quote: "  MY   weight is 70.2 kg " }), facts())).toEqual({ do: "log", kg: 70.2 });
	});

	it("does not match a quote whose spaces the text does not have: the words must be the same words", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "a 72" }), facts({ texts: ["a72 kg"] }))).toEqual({ do: "none", why: "not_yours" });
	});

	it("takes kg on an exact tie of the distances to the newest weight", () => {
		// 22 is as far from 15.98951607 read as kg as it is read as pounds (9.98 kg), so kg wins the tie.
		expect(checkAction(act({ action: "log", value: 22, quote: "22" }), facts({ texts: ["22"], newestKg: 15.98951607 }))).toEqual({ do: "log", kg: 22 });
	});

	it("accepts a quote from one of your earlier messages", () => {
		const earlier = facts({ texts: ["today", "I had 65.5 kg"] });
		expect(checkAction(act({ action: "log", value: 65.5, quote: "65.5 kg" }), earlier)).toEqual({ do: "log", kg: 65.5 });
	});

	it("takes the unit nearest the newest weight when the quote writes none, and kg on a tie", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "no 72" }), facts())).toEqual({ do: "log", kg: 72 });
		// 150 is nearer 70.2 kg read as pounds (68.0 kg) than as kilograms (150 kg is far away).
		expect(checkAction(act({ action: "log", value: 150, quote: "150" }), facts({ texts: ["150"] }))).toEqual({ do: "log", kg: 150 * 0.45359237 });
		// 100 is 29.8 kg from 70.2 read as kg, and 25.6 kg (lb read: 45.4) away read as pounds, so pounds.
		expect(checkAction(act({ action: "log", value: 100, quote: "100" }), facts({ texts: ["100"] }))).toEqual({ do: "log", kg: 100 * 0.45359237 });
		// With no newest weight the quote's words decide; a tie of distances goes to kg.
		expect(checkAction(act({ action: "log", value: 72, quote: "72" }), facts({ newestKg: undefined, texts: ["72"] }))).toEqual({ do: "ask", kind: "unit", value: 72, why: "no_unit" });
	});

	it("asks the unit when the quote writes none and there is no newest weight", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "no 72" }), facts({ newestKg: undefined }))).toEqual({ do: "ask", kind: "unit", value: 72, why: "no_unit" });
	});

	it("does not trust the model's unit: the quote decides, not the unit field", () => {
		expect(checkAction({ action: "log", value: 72, unit: "lb", quote: "72kg" }, facts())).toEqual({ do: "log", kg: 72 });
	});

	it("asks the body when the weight is outside the plausible range", () => {
		expect(checkAction(act({ action: "log", value: 400, quote: "400 kg" }), facts({ texts: ["400 kg"] }))).toEqual({ do: "ask", kind: "body", value: 400, kg: 400, why: "out_of_range" });
		expect(checkAction(act({ action: "log", value: 10, quote: "10 kg" }), facts({ texts: ["10 kg"] }))).toEqual({ do: "ask", kind: "body", value: 10, kg: 10, why: "out_of_range" });
		expect(checkAction(act({ action: "log", value: 20, quote: "20 kg" }), facts({ texts: ["20 kg"] }))).toEqual({ do: "log", kg: 20 });
		expect(checkAction(act({ action: "log", value: 300, quote: "300 kg" }), facts({ texts: ["300 kg"] }))).toEqual({ do: "log", kg: 300 });
	});

	it("asks the body when a hint reads the same weight as not yours", () => {
		const hinted = facts({ texts: ["bench press 120 kg"], hints: [{ kg: 120, candidate: false }] });
		expect(checkAction(act({ action: "log", value: 120, quote: "120 kg" }), hinted)).toEqual({ do: "ask", kind: "body", value: 120, kg: 120, why: "hint_not_yours" });
	});

	it("logs a weight a hint reads as yours, and a hint for another number does not count", () => {
		const hinted = facts({ texts: ["I weigh 80 kg"], hints: [{ kg: 80, candidate: true }, { kg: 120, candidate: false }] });
		expect(checkAction(act({ action: "log", value: 80, quote: "80 kg" }), hinted)).toEqual({ do: "log", kg: 80 });
		expect(checkAction(act({ action: "log", value: 80, quote: "80 kg" }), facts({ texts: ["80 kg"], hints: [{ kg: 120, candidate: false }] }))).toEqual({ do: "log", kg: 80 });
	});

	it("is none, and asks nothing, when the quote is not one of your words", () => {
		expect(checkAction(act({ action: "log", value: 70, quote: "seventy kilos" }), facts({ texts: ["no 72"] }))).toEqual({ do: "none", why: "not_yours" });
		expect(checkAction(act({ action: "log", value: 70, quote: "" }), facts())).toEqual({ do: "none", why: "not_yours" });
	});

	it("is none, and asks nothing, when the value is not written in the quote", () => {
		expect(checkAction(act({ action: "log", value: 99, quote: "72 kg" }), facts({ texts: ["72 kg"] }))).toEqual({ do: "none", why: "value_not_written" });
	});

	it("is none when the value is missing, zero or below", () => {
		expect(checkAction(act({ action: "log", quote: "72 kg" }), facts())).toEqual({ do: "none", why: "no_value" });
		expect(checkAction(act({ action: "log", value: 0, quote: "72 kg" }), facts())).toEqual({ do: "none", why: "no_value" });
		expect(checkAction(act({ action: "log", value: -3, quote: "72 kg" }), facts())).toEqual({ do: "none", why: "no_value" });
	});
});

describe("a change of a shown weight", () => {
	it("changes the record shown", () => {
		expect(checkAction({ ...act({ action: "change", quote: "no 72" }), record: 1, value: 72 }, facts())).toEqual({ do: "change", record: 1, kg: 72 });
	});

	it("is none when the record was not shown", () => {
		expect(checkAction({ ...act({ action: "change", quote: "no 72" }), record: 7, value: 72 }, facts())).toEqual({ do: "none", why: "no_record" });
		expect(checkAction({ ...act({ action: "change", quote: "no 72" }), value: 72 }, facts())).toEqual({ do: "none", why: "no_record" });
	});

	it("is none when the record is not a number of a shown weight, such as zero", () => {
		expect(checkAction({ ...act({ action: "change", quote: "no 72" }), record: 0, value: 72 }, facts())).toEqual({ do: "none", why: "no_record" });
	});

	it("is none, as a log is, when the quote is not yours", () => {
		expect(checkAction({ ...act({ action: "change", quote: "make it so" }), record: 1, value: 72 }, facts())).toEqual({ do: "none", why: "not_yours" });
	});

	it("is none when its value is missing", () => {
		expect(checkAction({ ...act({ action: "change", quote: "no 72" }), record: 1 }, facts())).toEqual({ do: "none", why: "no_value" });
	});
});

describe("a removal of a shown weight", () => {
	it("removes the record shown", () => {
		expect(checkAction({ ...act({ action: "remove", quote: "that wasn't me" }), record: 2 }, facts({ texts: ["that wasn't me"] }))).toEqual({ do: "remove", record: 2 });
	});

	it("is none when the record was not shown", () => {
		expect(checkAction({ ...act({ action: "remove", quote: "that wasn't me" }), record: 9 }, facts({ texts: ["that wasn't me"] }))).toEqual({ do: "none", why: "no_record" });
	});

	it("is none when the quote is not one of your words", () => {
		expect(checkAction({ ...act({ action: "remove", quote: "delete it" }), record: 1 }, facts({ texts: ["that wasn't me"] }))).toEqual({ do: "none", why: "not_yours" });
	});
});

describe("the model's none", () => {
	it("stays none", () => {
		expect(checkAction(act({ action: "none", quote: "a meal" }), facts())).toEqual({ do: "none", why: "model_none" });
	});
});

describe("checkActions", () => {
	it("checks each action in order, and an empty list checks to nothing", () => {
		expect(checkActions([], facts())).toEqual([]);
		expect(
			checkActions([act({ action: "none", quote: "x" }), act({ action: "log", value: 72, quote: "72kg" })], facts()),
		).toEqual([{ do: "none", why: "model_none" }, { do: "log", kg: 72 }]);
	});

	it("keeps the first write of a message, and a second write is none", () => {
		const two = [act({ action: "log", value: 72, quote: "72kg" }), { ...act({ action: "remove", quote: "72kg" }), record: 1 }, act({ action: "log", value: 72, quote: "72kg" })];
		expect(checkActions(two, facts()).map((item) => item.do === "none" ? item.why : item.do)).toEqual(["log", "one_write", "one_write"]);
	});

	it("an ask or a none does not use up the message's one write", () => {
		const list = [act({ action: "none", quote: "x" }), act({ action: "log", value: 500, quote: "500kg" }), act({ action: "log", value: 72, quote: "72kg" })];
		expect(checkActions(list, facts({ texts: ["500kg", "72kg"] })).map((item) => item.do)).toEqual(["none", "ask", "log"]);
	});

	it("two changes in one message: the first is written, the second is one_write", () => {
		const list = [act({ action: "change", record: 1, value: 72, quote: "no 72" }), act({ action: "change", record: 2, value: 72, quote: "72kg" })];
		expect(checkActions(list, facts()).map((item) => (item.do === "none" ? item.why : item.do))).toEqual(["change", "one_write"]);
	});
});
