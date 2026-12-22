import { describe, expect, it } from "vitest";
import { type CheckFacts, checkAction, checkActions } from "../../../src/workflows/weight/check.ts";
import type { ModelAction } from "../../../src/workflows/weight/schema.ts";

/** Facts for a message: its words, two weights shown (1 and 2), the newest at 70.2 kg, and the plausible range. */
function facts(over: Partial<CheckFacts> = {}): CheckFacts {
	return {
		message: "",
		words: ["no 72", "my weight is 70.2 kg, and 72kg"].join(" "),
		records: { 1: 70.2, 2: 68 },
		newestKg: 70.2,
		hints: [],
		range: [20, 300],
		sentAt: "2026-12-15T12:00:00.000Z",
		zone: undefined,
		...over,
	};
}

const act = (fields: Partial<ModelAction> & Pick<ModelAction, "action" | "quote">): ModelAction => ({ sure: true, ...fields }) as ModelAction;

describe("a log of a weight", () => {
	it("stores the value in the unit the quote writes", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "72kg" }), facts())).toEqual({ do: "log", kg: 72 });
		expect(checkAction(act({ action: "log", value: 156, quote: "156 lb" }), facts({ words: ["156 lb"].join(" ") }))).toEqual({ do: "log", kg: 70.8 });
	});

	it("takes a value with float noise (70.00000000000001) as the number the quote writes", () => {
		expect(checkAction(act({ action: "log", value: 70.2 + 1e-14, quote: "my weight is 70.2 kg" }), facts())).toEqual({ do: "log", kg: 70.2 });
		expect(checkAction(act({ action: "log", value: 70.00000000000001, quote: "70 kg" }), facts({ words: "70 kg" }))).toEqual({ do: "log", kg: 70 });
	});

	it("matches the quote to your words, ignoring case and extra spaces", () => {
		expect(checkAction(act({ action: "log", value: 70.2, quote: "  MY   weight is 70.2 kg " }), facts())).toEqual({ do: "log", kg: 70.2 });
	});

	it("does not match a quote whose spaces the text does not have: the words must be the same words", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "a 72" }), facts({ words: ["a72 kg"].join(" ") }))).toEqual({ do: "none", why: "not_yours" });
	});

	it("takes kg on an exact tie of the distances to the newest weight", () => {
		// 22 is exactly 6 kg from 16 read as kg, and 22 lb is exactly 10.0 kg, also 6 from 16: a true tie, so kg wins.
		expect(checkAction(act({ action: "log", value: 22, quote: "22" }), facts({ words: ["22"].join(" "), newestKg: 16 }))).toEqual({ do: "log", kg: 22 });
	});

	it("refuses a quote from one of your earlier messages, which is not in the message or the words: it is none, not_yours", () => {
		const earlier = facts({ message: "today", words: "today" });
		expect(checkAction(act({ action: "log", value: 65.5, quote: "65.5 kg" }), earlier)).toEqual({ do: "none", why: "not_yours" });
	});

	it("takes the unit nearest the newest weight when the quote writes none, and kg on a tie", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "no 72" }), facts())).toEqual({ do: "log", kg: 72 });
		// 150 is nearer 70.2 kg read as pounds (68.0 kg) than as kilograms (150 kg is far away).
		expect(checkAction(act({ action: "log", value: 150, quote: "150" }), facts({ words: ["150"].join(" ") }))).toEqual({ do: "log", kg: 68.0 });
		// 100 is 29.8 kg from 70.2 read as kg, and 25.6 kg (lb read: 45.4) away read as pounds, so pounds.
		expect(checkAction(act({ action: "log", value: 100, quote: "100" }), facts({ words: ["100"].join(" ") }))).toEqual({ do: "log", kg: 45.4 });
		// With no newest weight the quote's words decide; a tie of distances goes to kg.
		expect(checkAction(act({ action: "log", value: 72, quote: "72" }), facts({ newestKg: undefined, words: ["72"].join(" ") }))).toEqual({ do: "ask", kind: "unit", value: 72, why: "no_unit" });
	});

	it("asks the unit when the quote writes none and there is no newest weight", () => {
		expect(checkAction(act({ action: "log", value: 72, quote: "no 72" }), facts({ newestKg: undefined }))).toEqual({ do: "ask", kind: "unit", value: 72, why: "no_unit" });
	});

	it("does not trust the model's unit: the quote decides, not the unit field", () => {
		expect(checkAction({ action: "log", value: 72, unit: "lb", quote: "72kg", sure: true }, facts())).toEqual({ do: "log", kg: 72 });
	});

	it("asks the body when the weight is outside the plausible range", () => {
		expect(checkAction(act({ action: "log", value: 400, quote: "400 kg" }), facts({ words: ["400 kg"].join(" ") }))).toEqual({ do: "ask", kind: "body", value: 400, kg: 400, why: "out_of_range" });
		expect(checkAction(act({ action: "log", value: 10, quote: "10 kg" }), facts({ words: ["10 kg"].join(" ") }))).toEqual({ do: "ask", kind: "body", value: 10, kg: 10, why: "out_of_range" });
		expect(checkAction(act({ action: "log", value: 20, quote: "20 kg" }), facts({ words: ["20 kg"].join(" ") }))).toEqual({ do: "log", kg: 20 });
		expect(checkAction(act({ action: "log", value: 300, quote: "300 kg" }), facts({ words: ["300 kg"].join(" ") }))).toEqual({ do: "log", kg: 300 });
	});

	it("asks the body when a hint reads the same weight as not yours", () => {
		const hinted = facts({ words: ["bench press 120 kg"].join(" "), hints: [{ kg: 120, candidate: false }] });
		expect(checkAction(act({ action: "log", value: 120, quote: "120 kg" }), hinted)).toEqual({ do: "ask", kind: "body", value: 120, kg: 120, why: "hint_not_yours" });
	});

	it("logs a weight a hint reads as yours, and a hint for another number does not count", () => {
		const hinted = facts({ words: ["I weigh 80 kg"].join(" "), hints: [{ kg: 80, candidate: true }, { kg: 120, candidate: false }] });
		expect(checkAction(act({ action: "log", value: 80, quote: "80 kg" }), hinted)).toEqual({ do: "log", kg: 80 });
		expect(checkAction(act({ action: "log", value: 80, quote: "80 kg" }), facts({ words: ["80 kg"].join(" "), hints: [{ kg: 120, candidate: false }] }))).toEqual({ do: "log", kg: 80 });
	});

	it("is none, and asks nothing, when the quote is not one of your words", () => {
		expect(checkAction(act({ action: "log", value: 70, quote: "seventy kilos" }), facts({ words: ["no 72"].join(" ") }))).toEqual({ do: "none", why: "not_yours" });
		expect(checkAction(act({ action: "log", value: 70, quote: "" }), facts())).toEqual({ do: "none", why: "not_yours" });
	});

	it("is none, and asks nothing, when the value is not written in the quote", () => {
		expect(checkAction(act({ action: "log", value: 99, quote: "72 kg" }), facts({ words: ["72 kg"].join(" ") }))).toEqual({ do: "none", why: "value_not_written" });
	});

	it("is none when the value is written in the part's words but not in the quote the model gave", () => {
		const part = facts({ message: "I weigh 80 kg, and 99 is my lift", words: "I weigh 80 kg, and 99 is my lift" });
		expect(checkAction(act({ action: "log", value: 99, quote: "I weigh 80 kg" }), part)).toEqual({ do: "none", why: "value_not_written" });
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
		expect(checkAction({ ...act({ action: "remove", quote: "that wasn't me" }), record: 2 }, facts({ words: ["that wasn't me"].join(" ") }))).toEqual({ do: "remove", record: 2 });
	});

	it("is none when the record was not shown", () => {
		expect(checkAction({ ...act({ action: "remove", quote: "that wasn't me" }), record: 9 }, facts({ words: ["that wasn't me"].join(" ") }))).toEqual({ do: "none", why: "no_record" });
	});

	it("is none when the quote is not one of your words", () => {
		expect(checkAction({ ...act({ action: "remove", quote: "delete it" }), record: 1 }, facts({ words: ["that wasn't me"].join(" ") }))).toEqual({ do: "none", why: "not_yours" });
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
		expect(checkActions(two, facts()).map((item) => item.do === "none" ? item.why : item.do)).toEqual(["log", "one_write"]);
	});

	it("an ask or a none does not use up the message's one write", () => {
		const list = [act({ action: "none", quote: "x" }), act({ action: "log", value: 500, quote: "500kg" }), act({ action: "log", value: 72, quote: "72kg" })];
		expect(checkActions(list, facts({ words: ["500kg", "72kg"].join(" ") })).map((item) => item.do)).toEqual(["none", "ask", "log"]);
	});

	it("two changes in one message: the first is written, the second is one_write", () => {
		const list = [act({ action: "change", record: 1, value: 72, quote: "no 72" }), act({ action: "change", record: 2, value: 72, quote: "72kg" })];
		expect(checkActions(list, facts()).map((item) => (item.do === "none" ? item.why : item.do))).toEqual(["change", "one_write"]);
	});
});

describe("an action the model is not sure of is asked about", () => {
	it("an unsure log asks the body, with the kilograms and why model_unsure", () => {
		expect(checkAction(act({ action: "log", value: 70, quote: "70 kg", sure: false }), facts({ words: ["70 kg"].join(" ") }))).toEqual({ do: "ask", kind: "body", value: 70, kg: 70, why: "model_unsure" });
	});

	it("an unsure change asks the change of the shown record", () => {
		expect(checkAction({ ...act({ action: "change", quote: "no 72", sure: false }), record: 1, value: 72 }, facts())).toEqual({ do: "ask", kind: "change", record: 1, kg: 72, why: "model_unsure" });
	});

	it("an unsure removal asks the removal of the shown record", () => {
		expect(checkAction({ ...act({ action: "remove", quote: "that wasn't me", sure: false }), record: 2 }, facts({ words: ["that wasn't me"].join(" ") }))).toEqual({ do: "ask", kind: "remove", record: 2, why: "model_unsure" });
	});

	it("an unsure action that fails a check stays a none: a value not written is never asked about", () => {
		expect(checkAction(act({ action: "log", value: 99, quote: "72 kg", sure: false }), facts({ words: ["72 kg"].join(" ") }))).toEqual({ do: "none", why: "value_not_written" });
	});

	it("an unsure action that fails a check keeps the check's own question", () => {
		expect(checkAction(act({ action: "log", value: 400, quote: "400 kg", sure: false }), facts({ words: ["400 kg"].join(" ") }))).toEqual({ do: "ask", kind: "body", value: 400, kg: 400, why: "out_of_range" });
	});
});

describe("the writes of one message", () => {
	it("two sure logs of 70 and 72 give one which ask, with both kilograms", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg" }), act({ action: "log", value: 72, quote: "72 kg" })];
		expect(checkActions(list, facts({ words: ["70 kg, then 72 kg"].join(" ") }))).toEqual([{ do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" }]);
	});

	it("a which ask takes the place of the first write, and keeps the asks and nones around it", () => {
		const list = [act({ action: "none", quote: "x" }), act({ action: "log", value: 70, quote: "70 kg" }), act({ action: "log", value: 72, quote: "72 kg" })];
		expect(checkActions(list, facts({ words: ["70 kg, then 72 kg"].join(" ") })).map((item) => item.do)).toEqual(["none", "ask"]);
	});

	it("two identical logs give one log: the repeat is dropped", () => {
		const list = [act({ action: "log", value: 72, quote: "72kg" }), act({ action: "log", value: 72, quote: "72kg" })];
		expect(checkActions(list, facts())).toEqual([{ do: "log", kg: 72 }]);
	});

	it("a repeat of a write beside a which ask is dropped: it is not asked about again", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg" }), act({ action: "log", value: 72, quote: "72 kg" }), act({ action: "log", value: 72, quote: "72 kg" })];
		expect(checkActions(list, facts({ words: ["70 kg, then 72 kg"].join(" ") }))).toEqual([{ do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" }]);
	});

	it("a change counts toward the which ask, as a log does", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg" }), { ...act({ action: "change", quote: "no 72" }), record: 1, value: 72 }];
		expect(checkActions(list, facts({ words: ["70 kg, and no 72"].join(" ") }))).toEqual([{ do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" }]);
	});

	it("a log and a removal give the log, and the removal is one_write", () => {
		const list = [act({ action: "log", value: 72, quote: "72kg" }), { ...act({ action: "remove", quote: "72kg" }), record: 1 }];
		expect(checkActions(list, facts()).map((item) => (item.do === "none" ? item.why : item.do))).toEqual(["log", "one_write"]);
	});
});

describe("the whole message and the part's words", () => {
	it("a part given as only its number logs when the quote is in the whole message and the value is in the part", () => {
		const part = facts({ message: "I had rice for breakfast my weight is 75 kg", words: "75 kg" });
		expect(checkAction(act({ action: "log", value: 75, quote: "my weight is 75 kg" }), part)).toEqual({ do: "log", kg: 75 });
	});

	it("a part does not log another part's number: the wife's part logging 73 is none, value_not_written", () => {
		const wife = facts({ message: "my wife's weight is 51 kg and mine is 73 kg", words: "my wife's weight is 51 kg" });
		expect(checkAction(act({ action: "log", value: 73, quote: "mine is 73 kg" }), wife)).toEqual({ do: "none", why: "value_not_written" });
	});

	it("an answer such as yes does not log the weight an earlier message wrote: it is none, not_yours", () => {
		const answer = facts({ message: "yes", words: "yes" });
		expect(checkAction(act({ action: "log", value: 120, quote: "I weigh 120 kg" }), answer)).toEqual({ do: "none", why: "not_yours" });
	});

	it("a remove quoting only an earlier message is none, not_yours", () => {
		const answer = facts({ message: "yes", words: "yes" });
		expect(checkAction({ ...act({ action: "remove", quote: "that wasn't me" }), record: 1 }, answer)).toEqual({ do: "none", why: "not_yours" });
	});

	it("a quote from the message or from the part's words still passes", () => {
		expect(checkAction(act({ action: "log", value: 75, quote: "my weight is 75 kg" }), facts({ message: "I had rice, my weight is 75 kg", words: "75 kg" }))).toEqual({ do: "log", kg: 75 });
		expect(checkAction(act({ action: "log", value: 72, quote: "72 kg" }), facts({ message: "72 kg", words: "72 kg" }))).toEqual({ do: "log", kg: 72 });
	});

	it("a removal quoting the whole message is yours", () => {
		const whole = facts({ message: "that wasn't me, I had rice", words: "that wasn't me" });
		expect(checkAction({ ...act({ action: "remove", quote: "I had rice" }), record: 1 }, whole)).toEqual({ do: "remove", record: 1 });
	});
});

describe("the unsure asks that make a which question", () => {
	it("two unsure logs of 70 and 72 give one which ask with both kilograms", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg", sure: false }), act({ action: "log", value: 72, quote: "72 kg", sure: false })];
		expect(checkActions(list, facts({ words: ["70 kg, then 72 kg"].join(" ") }))).toEqual([{ do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" }]);
	});

	it("an unsure log of 70 and a sure log of 72 give one which ask with both kilograms", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg", sure: false }), act({ action: "log", value: 72, quote: "72 kg" })];
		expect(checkActions(list, facts({ words: ["70 kg, then 72 kg"].join(" ") }))).toEqual([{ do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" }]);
	});

	it("two unsure logs of the same kilogram give one body ask", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg", sure: false }), act({ action: "log", value: 70, quote: "70 kg", sure: false })];
		expect(checkActions(list, facts({ words: ["70 kg"].join(" ") }))).toEqual([{ do: "ask", kind: "body", value: 70, kg: 70, why: "model_unsure" }]);
	});

	it("a unit ask is not a candidate: it stays, and the unsure log of 70 stays its own body ask", () => {
		const list = [act({ action: "log", value: 72, quote: "72" }), act({ action: "log", value: 70, quote: "70 kg", sure: false })];
		expect(checkActions(list, facts({ newestKg: undefined, words: ["72", "70 kg"].join(" ") })).map((item) => item.do)).toEqual(["ask", "ask"]);
		expect(checkActions(list, facts({ newestKg: undefined, words: ["72", "70 kg"].join(" ") }))[0]).toEqual({ do: "ask", kind: "unit", value: 72, why: "no_unit" });
	});

	it("a removal beside a which question is one_write: it is not a candidate, and the which ask stands", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg", sure: false }), act({ action: "log", value: 72, quote: "72 kg", sure: false }), { ...act({ action: "remove", quote: "that wasn't me" }), record: 1 }];
		expect(checkActions(list, facts({ words: ["70 kg, then 72 kg", "that wasn't me"].join(" ") }))).toEqual([
			{ do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" },
			{ do: "none", why: "one_write" },
		]);
	});

	it("the which ask is placed at the first candidate, after a none that comes before it", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg", sure: false }), act({ action: "none", quote: "x" }), act({ action: "log", value: 72, quote: "72 kg", sure: false })];
		expect(checkActions(list, facts({ words: ["70 kg, then 72 kg"].join(" ") })).map((item) => item.do)).toEqual(["ask", "none"]);
	});

	it("an unsure removal is not a candidate: it stays a removal ask beside the body ask", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg", sure: false }), { ...act({ action: "remove", quote: "that wasn't me", sure: false }), record: 1 }];
		expect(checkActions(list, facts({ words: ["70 kg", "that wasn't me"].join(" ") }))).toEqual([
			{ do: "ask", kind: "body", value: 70, kg: 70, why: "model_unsure" },
			{ do: "ask", kind: "remove", record: 1, why: "model_unsure" },
		]);
	});

	it("an unsure change joins the which question with its kilograms", () => {
		const list = [{ ...act({ action: "change", quote: "no 72", sure: false }), record: 1, value: 72 }, act({ action: "log", value: 70, quote: "70 kg", sure: false })];
		expect(checkActions(list, facts({ words: ["no 72", "70 kg"].join(" ") }))).toEqual([{ do: "ask", kind: "which", kgs: [72, 70], why: "two_writes" }]);
	});

	it("a sure log of the same kilogram as an unsure log is the write: the unsure ask stays, and the log is kept", () => {
		const list = [act({ action: "log", value: 70, quote: "70 kg", sure: false }), act({ action: "log", value: 70, quote: "70 kg" })];
		expect(checkActions(list, facts({ words: ["70 kg"].join(" ") }))).toEqual([
			{ do: "ask", kind: "body", value: 70, kg: 70, why: "model_unsure" },
			{ do: "log", kg: 70 },
		]);
	});

	it("two identical unit asks give one: a repeat of any item is dropped", () => {
		const list = [act({ action: "log", value: 72, quote: "72" }), act({ action: "log", value: 72, quote: "72" })];
		expect(checkActions(list, facts({ newestKg: undefined, words: ["72"].join(" ") }))).toEqual([{ do: "ask", kind: "unit", value: 72, why: "no_unit" }]);
	});
});
