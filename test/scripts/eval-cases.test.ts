import { describe, expect, it } from "vitest";
import { type Case, type Observed, judgeOutcome, parseCases, sameKgs } from "../../scripts/eval-cases.ts";

const single = { id: "self-short", message: "70.2 kg today", expect: { stores: [70.2], question: "allowed" } };
const conversation = {
	id: "conv-remove-then-set",
	messages: [{ text: "70.2 kg" }, { text: "that wasn't my weight", reply: "previous" }, { text: "my weight is 80 kg" }],
	expect: { stores: [80], question: "allowed" },
};

function observed(extra: Partial<Observed> = {}): Observed {
	return { stored: [], questions: 0, replies: [], readFailed: false, ...extra };
}

function caseOf(expect: Partial<Case["expect"]>, extra: Partial<Case> = {}): Case {
	return { id: "x", message: "70 kg", ...extra, expect: { stores: [70], question: "allowed", ...expect } };
}

describe("parseCases", () => {
	it("parses a single-message case", () => {
		expect(parseCases([single])).toEqual([{ id: "self-short", message: "70.2 kg today", expect: { stores: [70.2], question: "allowed" } }]);
	});

	it("parses a conversation case, keeping the replies", () => {
		const [parsed] = parseCases([conversation]);
		expect(parsed?.messages).toEqual([{ text: "70.2 kg" }, { text: "that wasn't my weight", reply: "previous" }, { text: "my weight is 80 kg" }]);
		expect(parsed?.message).toBeUndefined();
	});

	it("keeps replyHas when it is given", () => {
		const [parsed] = parseCases([{ ...conversation, expect: { stores: [80], question: "forbidden", replyHas: "80" } }]);
		expect(parsed?.expect).toEqual({ stores: [80], question: "forbidden", replyHas: "80" });
	});

	it("refuses a case with neither message nor messages", () => {
		expect(() => parseCases([{ id: "bare", expect: { stores: [], question: "allowed" } }])).toThrow(/bare.*exactly one of message or messages/);
	});

	it("refuses a case with both message and messages", () => {
		expect(() => parseCases([{ ...conversation, message: "70 kg" }])).toThrow(/conv-remove-then-set.*exactly one/);
	});

	it("refuses a reply other than previous", () => {
		const bad = { ...conversation, messages: [{ text: "70 kg" }, { text: "no", reply: "next" }] };
		expect(() => parseCases([bad])).toThrow(/only "previous" is allowed/);
	});

	it("refuses a reply to the previous message when there is none", () => {
		const bad = { ...conversation, messages: [{ text: "70 kg", reply: "previous" }] };
		expect(() => parseCases([bad])).toThrow(/first message cannot reply/);
	});

	it("refuses an empty messages list", () => {
		expect(() => parseCases([{ ...conversation, messages: [] }])).toThrow(/non-empty list/);
	});

	it("refuses an expect without a question rule", () => {
		expect(() => parseCases([{ ...single, expect: { stores: [70], question: "maybe" } }])).toThrow(/expect.question must be one of/);
	});

	it("refuses a list that is not a list", () => {
		expect(() => parseCases({ id: "x" })).toThrow(/must be a list/);
	});
});

describe("sameKgs", () => {
	it("accepts kilograms within 0.2 kg in any order", () => {
		expect(sameKgs([74.1, 73], [73, 74])).toBe(true);
	});

	it("refuses a different count or a value 0.3 kg away", () => {
		expect(sameKgs([73], [73, 74])).toBe(false);
		expect(sameKgs([73.3], [73])).toBe(false);
	});
});

describe("judgeOutcome", () => {
	it("passes a store within 0.2 kg", () => {
		expect(judgeOutcome(caseOf({}), observed({ stored: [70.15] }))).toEqual([]);
	});

	it("fails a missing store when nothing asked", () => {
		expect(judgeOutcome(caseOf({}), observed())).toEqual(['stored [], expected [70]']);
	});

	it("passes a question where a store was expected", () => {
		expect(judgeOutcome(caseOf({}), observed({ questions: 1 }))).toEqual([]);
	});

	it("fails a question that is forbidden", () => {
		expect(judgeOutcome(caseOf({ question: "forbidden" }), observed({ stored: [70], questions: 1 }))).toEqual(["asked a question"]);
	});

	it("fails when a question is required and none was asked", () => {
		expect(judgeOutcome(caseOf({ question: "required", stores: [] }), observed())).toEqual(["no question"]);
	});

	it("passes replyHas when the last reply contains the text", () => {
		const c = caseOf({ stores: [80], question: "forbidden", replyHas: "80" });
		expect(judgeOutcome(c, observed({ stored: [80], replies: ["ok", "80 kg today"] }))).toEqual([]);
	});

	it("fails replyHas when only an earlier reply contains the text", () => {
		const c = caseOf({ stores: [80], question: "forbidden", replyHas: "80" });
		expect(judgeOutcome(c, observed({ stored: [80], replies: ["80 kg", "done"] }))).toEqual(['last reply lacks "80"']);
	});

	it("fails a read-failed run", () => {
		expect(judgeOutcome(caseOf({}), observed({ stored: [70], readFailed: true }))).toEqual(["read failed"]);
	});

	it("reports every reason at once", () => {
		const c = caseOf({ stores: [70], question: "forbidden", replyHas: "70" });
		expect(judgeOutcome(c, observed({ stored: [], questions: 1, replies: ["x"], readFailed: true }))).toEqual([
			"asked a question",
			"read failed",
			'last reply lacks "70"',
		]);
	});
});
