import { describe, expect, it } from "vitest";
import { withDay } from "../../../src/workflows/weight/day.ts";
import { type CheckFacts, checkAction } from "../../../src/workflows/weight/check.ts";
import type { ModelAction } from "../../../src/workflows/weight/schema.ts";

/** A Wednesday, 16 December 2026, 08:00 UTC: "yesterday" is 15 December, "Monday" is 14 December. */
const SENT = "2026-12-16T08:00:00.000Z";

/** Facts for a message with the given words: the message and the part's words are the same text here. */
function facts(words: string, over: Partial<CheckFacts> = {}): CheckFacts {
	return {
		message: words,
		words,
		records: { 1: 70.2, 2: 68 },
		newestKg: 70.2,
		hints: [],
		range: [20, 300],
		sentAt: SENT,
		zone: "UTC",
		...over,
	};
}

const act = (fields: Partial<ModelAction> & Pick<ModelAction, "action" | "quote">): ModelAction => ({ sure: true, ...fields }) as ModelAction;

describe("a log on a past day", () => {
	it("is stored at that day's configured time, when the day words are in the words", () => {
		const words = "74 kg on Monday";
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "Monday" }), facts(words))).toEqual({
			do: "log",
			kg: 74,
			at: "2026-12-14T08:00:00.000Z",
		});
	});

	it("is stored at the message's own time when the day is the message's day", () => {
		const words = "74 kg today";
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "today" }), facts(words))).toEqual({ do: "log", kg: 74 });
	});

	it("an empty day is no day: the weight is stored at the message's time", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "  " }), facts("74 kg"))).toEqual({ do: "log", kg: 74 });
	});

	it("a day the words do not name was invented: the action is none, day_not_yours", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "Monday" }), facts("74 kg"))).toEqual({ do: "none", why: "day_not_yours" });
	});

	it("a day words that are unreadable, such as tomorrow, asks for the day", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "tomorrow" }), facts("74 kg tomorrow"))).toEqual({
			do: "ask",
			kind: "day",
			kg: 74,
			words: "tomorrow",
			why: "bad_day",
		});
	});

	it("a day after the message's day asks for the day", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "20.12.2026" }), facts("74 kg on 20.12.2026"))).toEqual({
			do: "ask",
			kind: "day",
			kg: 74,
			words: "20.12.2026",
			why: "bad_day",
		});
	});

	it("a day older than the limit asks for the day", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "1 nov" }), facts("74 kg on 1 nov"))).toEqual({
			do: "ask",
			kind: "day",
			kg: 74,
			words: "1 nov",
			why: "bad_day",
		});
	});

	it("a log the model is not sure of keeps the model's question, and the question carries the day's time", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "Monday", sure: false }), facts("74 kg on Monday"))).toEqual({
			do: "ask",
			kind: "body",
			value: 74,
			kg: 74,
			why: "model_unsure",
			at: "2026-12-14T08:00:00.000Z",
		});
	});

	it("a change the model is not sure of carries the day's time on its question", () => {
		expect(checkAction(act({ action: "change", record: 1, value: 72, quote: "72 kg", day: "Monday", sure: false }), facts("72 kg on Monday"))).toEqual({
			do: "ask",
			kind: "change",
			record: 1,
			kg: 72,
			why: "model_unsure",
			at: "2026-12-14T08:00:00.000Z",
		});
	});

	it("a log the model is not sure of, with an unreadable day, asks about the day", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "tomorrow", sure: false }), facts("74 kg tomorrow"))).toEqual({
			do: "ask",
			kind: "day",
			kg: 74,
			words: "tomorrow",
			why: "bad_day",
		});
	});

	it("a question about a removal is not dated: the day words are only checked to be yours", () => {
		expect(checkAction(act({ action: "remove", record: 1, quote: "remove Monday", day: "Monday", sure: false }), facts("remove Monday"))).toEqual({
			do: "ask",
			kind: "remove",
			record: 1,
			why: "model_unsure",
		});
	});
});

describe("a change on a past day", () => {
	it("the replacement row takes that day's configured time", () => {
		expect(checkAction(act({ action: "change", record: 1, value: 72, quote: "72 kg", day: "Monday" }), facts("72 kg on Monday"))).toEqual({
			do: "change",
			record: 1,
			kg: 72,
			at: "2026-12-14T08:00:00.000Z",
		});
	});

	it("a change with a day the words do not name is none, day_not_yours", () => {
		expect(checkAction(act({ action: "change", record: 1, value: 72, quote: "72 kg", day: "Monday" }), facts("72 kg"))).toEqual({ do: "none", why: "day_not_yours" });
	});

	it("a change with an unreadable day asks about the change, as the change would be without a day", () => {
		expect(checkAction(act({ action: "change", record: 1, value: 72, quote: "72 kg", day: "tomorrow" }), facts("72 kg tomorrow"))).toEqual({
			do: "ask",
			kind: "change",
			record: 1,
			kg: 72,
			why: "bad_day",
		});
	});

describe("the day words are matched as written", () => {
	it("a day with a space in it matches the words with that space, and extra spaces around it are not part of it", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: " Monday " }), facts("74 kg on Monday"))).toEqual({
			do: "log",
			kg: 74,
			at: "2026-12-14T08:00:00.000Z",
		});
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "1 4" }), facts("74 kg, 14"))).toEqual({ do: "none", why: "day_not_yours" });
	});

	it("the day words may be in the whole message, not only in the part's words", () => {
		const whole = facts("74 kg", { message: "74 kg on Monday, and 73 kg" });
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "Monday" }), whole)).toEqual({
			do: "log",
			kg: 74,
			at: "2026-12-14T08:00:00.000Z",
		});
	});

	it("a double space in the words is one space, as in a quote", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "14  dec" }), facts("74 kg on 14 dec"))).toEqual({
			do: "log",
			kg: 74,
			at: "2026-12-14T08:00:00.000Z",
		});
	});
});

describe("a question the model is unsure of, on a day (ticket 53)", () => {
	it("an unsure log on a past day keeps the day as the question's time", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "Monday", sure: false }), facts("74 kg on Monday"))).toStrictEqual({
			do: "ask",
			kind: "body",
			value: 74,
			kg: 74,
			why: "model_unsure",
			at: "2026-12-14T08:00:00.000Z",
		});
	});

	it("an unsure change on a past day keeps the day as the question's time", () => {
		expect(checkAction(act({ action: "change", record: 1, value: 72, quote: "72 kg", day: "Monday", sure: false }), facts("72 kg on Monday"))).toStrictEqual({
			do: "ask",
			kind: "change",
			record: 1,
			kg: 72,
			why: "model_unsure",
			at: "2026-12-14T08:00:00.000Z",
		});
	});

	it("an unsure log on the message's own day has no time of its own", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "today", sure: false }), facts("74 kg today"))).toStrictEqual({
			do: "ask",
			kind: "body",
			value: 74,
			kg: 74,
			why: "model_unsure",
		});
	});

	it("an unsure log with a day code cannot read asks about the day, not the body", () => {
		expect(checkAction(act({ action: "log", value: 74, quote: "74 kg", day: "tomorrow", sure: false }), facts("74 kg tomorrow"))).toStrictEqual({
			do: "ask",
			kind: "day",
			kg: 74,
			words: "tomorrow",
			why: "bad_day",
		});
	});

	it("an unsure change with a day code cannot read asks about the change, with no time", () => {
		expect(checkAction(act({ action: "change", record: 1, value: 72, quote: "72 kg", day: "tomorrow", sure: false }), facts("72 kg tomorrow"))).toStrictEqual({
			do: "ask",
			kind: "change",
			record: 1,
			kg: 72,
			why: "bad_day",
		});
	});

	it("a removal question with a day code cannot read is not dated: it is left as it is", () => {
		expect(checkAction(act({ action: "remove", record: 1, quote: "wrong", day: "tomorrow", sure: false }), facts("wrong tomorrow"))).toStrictEqual({
			do: "ask",
			kind: "remove",
			record: 1,
			why: "model_unsure",
		});
	});

	it("a unit question is not dated: its day is checked to be yours and otherwise left as it is", () => {
		const unit = { do: "ask", kind: "unit", value: 72, why: "no_unit" } as const;
		expect(withDay(unit, act({ action: "log", value: 72, quote: "72", day: "Monday", sure: false }), facts("72 kg on Monday"))).toStrictEqual(unit);
	});
});
});

describe("the day words with punctuation after them (ticket 17, eval part 3)", () => {
	it("Monday, with a trailing comma is Monday: the weight is stored on that day", () => {
		const words = "74 kg on Monday";
		const action = act({ action: "log", value: 74, quote: "74 kg", day: "Monday," });
		const item = withDay(checkAction(action, facts(words)), action, facts(words));
		expect(item).toMatchObject({ do: "log", at: expect.stringMatching(/^2026-12-14T/) });
	});
});
