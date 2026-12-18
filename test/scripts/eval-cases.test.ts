import { describe, expect, it } from "vitest";
import type { LocalReply } from "../../src/models/ollama.ts";
import { type Case, type Observed, judgeOutcome, parseCases, sameKgs, settled, tracing, type TracedCall } from "../../scripts/eval-cases.ts";

const single = { id: "self-short", message: "70.2 kg today", expect: { stores: [70.2], question: "allowed" } };
const conversation = {
	id: "conv-remove-then-set",
	messages: [{ text: "70.2 kg" }, { text: "that wasn't my weight", reply: "previous" }, { text: "my weight is 80 kg" }],
	expect: { stores: [80], question: "allowed" },
};

function observed(extra: Partial<Observed> = {}): Observed {
	return { stored: [], questions: 0, replies: [], openQuestions: [], readFailed: false, timedOut: false, ...extra };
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

describe("a weight whose question is still open", () => {
	const judge = (stores: number[], stored: number[], openQuestions: string[]) =>
		judgeOutcome({ id: "x", message: "m", expect: { stores, question: "allowed" } }, observed({ stored, openQuestions }));

	it("passes a missing weight that an open question names", () => {
		expect(judge([74, 73], [73], ["Is 74.0 kg your body weight?"])).toEqual([]);
	});

	it("passes an extra weight that an open question names", () => {
		expect(judge([80], [70.2, 80], ["Should I remove 70.2 kg of today?"])).toEqual([]);
	});

	it("fails an extra weight that no open question names", () => {
		expect(judge([], [72], ["Is 70.0 kg your body weight?"])).toEqual(['stored [72], expected []']);
	});

	it("passes a wrong weight when an open question names both the missing and the extra one", () => {
		expect(judge([82], [80], ["Which is your weight: 80.0 kg or 82.0 kg?"])).toEqual([]);
	});

	it("behaves as before when no question is open: a different weight fails", () => {
		expect(judge([70], [72], [])).toEqual(['stored [72], expected [70]']);
		expect(judge([70], [70.1], [])).toEqual([]);
	});
});

describe("settled", () => {
	it("is true when there are no tasks", () => {
		expect(settled([])).toBe(true);
	});

	it("is false while a task is running or pending", () => {
		expect(settled([{ status: "running" }])).toBe(false);
		expect(settled([{ status: "waiting" }, { status: "pending" }])).toBe(false);
	});

	it("is true when every task waits, sleeps or is terminal", () => {
		expect(settled([{ status: "waiting" }, { status: "sleeping" }, { status: "terminal" }])).toBe(true);
	});
});

describe("timed out", () => {
	it("fails a case that timed out", () => {
		expect(judgeOutcome(caseOf({}), observed({ stored: [70], timedOut: true }))).toEqual(["timed out"]);
	});
});

describe("tracing", () => {
	const reply: LocalReply = { text: "Got it", request: {}, response: {}, tokens: {}, truncated: false };

	it("records each call with its rules, content, reply and time, and returns the reply unchanged", async () => {
		const calls: TracedCall[] = [];
		const clock = [100, 130];
		const client = async () => reply;
		const traced = tracing(client, calls, () => clock.shift() ?? 0);
		const got = await traced({
			model: "m",
			items: [
				{ label: "a", part: "rules", text: "Read the weight." },
				{ label: "b", part: "content", text: "Weight 75 kg." },
				{ label: "c", part: "content", text: "Breakfast." },
			],
		});
		expect(got).toBe(reply);
		expect(calls).toEqual([{ step: "Read the weight.", ms: 30, content: "Weight 75 kg.\n---\nBreakfast.", reply: "Got it" }]);
	});

	it("cuts the step to 60 characters", async () => {
		const calls: TracedCall[] = [];
		const traced = tracing(async () => reply, calls, () => 0);
		await traced({ model: "m", items: [{ label: "a", part: "rules", text: "x".repeat(100) }] });
		expect(calls[0]?.step).toBe("x".repeat(60));
	});
});

