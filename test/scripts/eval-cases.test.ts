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

describe("expect.days: each stored weight on its day", () => {
	const SENT = "2026-12-15T08:00:00.000Z";
	const two = (extra: Partial<Observed>) =>
		observed({ stored: [74, 73], sentAt: SENT, storedDays: [{ kg: 74, day: "2026-12-14" }, { kg: 73, day: "2026-12-15" }], ...extra });
	const twoDays = (): Case => ({ id: "long-two-days", message: "my weight was 74 kg on Monday and 73 kg on Tuesday", expect: { stores: [74, 73], days: ["Monday", "Tuesday"], question: "allowed" } });

	it("parses days, a list of texts", () => {
		const [parsed] = parseCases([{ ...twoDays() }]);
		expect(parsed?.expect).toEqual({ stores: [74, 73], days: ["Monday", "Tuesday"], question: "allowed" });
	});

	it("refuses days that are not a list of texts", () => {
		expect(() => parseCases([{ ...twoDays(), expect: { stores: [74], days: "Monday", question: "allowed" } }])).toThrow(/expect.days must be a list of texts/);
	});

	it("passes when each expected weight is stored on the day its words name", () => {
		expect(judgeOutcome(twoDays(), two({}))).toEqual([]);
	});

	it("fails a weight stored on the wrong day, and names it", () => {
		const wrong = two({ storedDays: [{ kg: 74, day: "2026-12-15" }, { kg: 73, day: "2026-12-15" }] });
		expect(judgeOutcome(twoDays(), wrong)).toEqual(["not stored on its day: 74 kg on Monday"]);
	});

	it("fails when the observed days or the sent time are missing", () => {
		expect(judgeOutcome(twoDays(), observed({ stored: [74, 73] }))).toEqual(["not stored on its day: 74 kg on Monday, 73 kg on Tuesday"]);
	});

	it("passes a case without days whatever the stored days are", () => {
		expect(judgeOutcome(caseOf({ stores: [70] }), observed({ stored: [70], storedDays: [{ kg: 70, day: "2001-01-01" }] }))).toEqual([]);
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


describe("expect.foods: each word in a stored food item's name (ticket 16, round 2b)", () => {
	const food = (foods: unknown): Case => ({ id: "food-case", message: "2 eggs and toast", expect: { stores: [], question: "allowed", foods: foods as string[] } });
	const withItems = (items: string[]): Observed => observed({ storedFoods: items });

	it("parses foods, a list of texts", () => {
		const [parsed] = parseCases([{ id: "food-case", message: "2 eggs and toast", expect: { stores: [], question: "allowed", foods: ["egg", "bread"] } }]);
		expect(parsed?.expect.foods).toEqual(["egg", "bread"]);
	});

	it("refuses foods that are not a list of texts", () => {
		expect(() => parseCases([{ id: "food-case", message: "x", expect: { stores: [], question: "allowed", foods: "egg" } }])).toThrow(/foods/);
	});

	it("passes when each word has its own item, in any order and whatever the case of the name", () => {
		expect(judgeOutcome(food(["egg", "bread"]), withItems(["Bread, white, toasted", "Egg, whole, raw"]))).toEqual([]);
	});

	it("fails a word that no item has, and names it", () => {
		const why = judgeOutcome(food(["egg", "bread"]), withItems(["Egg, whole, raw"]));
		expect(why).toEqual(["no stored food for bread"]);
	});

	it("counts one item for one word only: two words need two items", () => {
		expect(judgeOutcome(food(["rice", "rice"]), withItems(["Rice, white, cooked"]))).toEqual(["no stored food for rice"]);
	});

	it("passes a case without foods whatever the stored foods are", () => {
		expect(judgeOutcome({ id: "plain", message: "x", expect: { stores: [], question: "allowed" } }, withItems([]))).toEqual([]);
	});
});

describe("expect.trainings: each word in a stored training's text (ticket 17, round B)", () => {
	const training = (trainings: unknown): Case => ({ id: "train-case", message: "bench press 120 kg", expect: { stores: [], question: "allowed", trainings: trainings as string[] } });
	const withTrainings = (storedTrainings: string[]) => observed({ storedTrainings });

	it("parses trainings, a list of texts", () => {
		const [parsed] = parseCases([{ id: "train-case", message: "x", expect: { stores: [], question: "allowed", trainings: ["bench"] } }]);
		expect(parsed?.expect.trainings).toEqual(["bench"]);
	});

	it("refuses trainings that are not a list of texts", () => {
		expect(() => parseCases([{ id: "train-case", message: "x", expect: { stores: [], question: "allowed", trainings: "bench" } }])).toThrow(/trainings/);
	});

	it("passes when a stored training holds the word, in any case", () => {
		expect(judgeOutcome(training(["Bench"]), withTrainings(["strength bench press"]))).toEqual([]);
	});

	it("fails a word that no stored training holds, and names it", () => {
		expect(judgeOutcome(training(["bench", "squat"]), withTrainings(["strength bench press"]))).toEqual(["no stored training for squat"]);
	});
});

describe("an open question holds a food or a training word (eval part 8)", () => {
	const foods = (words: string[], storedFoods: string[], openQuestions: string[]) =>
		judgeOutcome({ id: "x", message: "m", expect: { stores: [], question: "allowed", foods: words } }, observed({ storedFoods, openQuestions }));
	const trainings = (words: string[], storedTrainings: string[], openQuestions: string[]) =>
		judgeOutcome({ id: "x", message: "m", expect: { stores: [], question: "allowed", trainings: words } }, observed({ storedTrainings, openQuestions }));

	it("passes a food word that an open question names, as a weight is passed", () => {
		expect(foods(["rice"], [], ["I couldn't find rice 150 g in the food list. Log the rest?"])).toEqual([]);
	});

	it("still fails a food word that no open question names and no stored food has", () => {
		expect(foods(["rice", "chicken"], [], ["I couldn't find rice 150 g in the food list. Log the rest?"])).toEqual(["no stored food for chicken"]);
	});

	it("still fails a food word with no question open", () => {
		expect(foods(["rice"], [], [])).toEqual(["no stored food for rice"]);
	});

	it("passes a training word that an open question names", () => {
		expect(trainings(["pull"], [], ["Log pull ups 3 × 10?"])).toEqual([]);
	});

	it("still fails a training word that no open question names", () => {
		expect(trainings(["pull"], [], ["Log handstand 10?"])).toEqual(["no stored training for pull"]);
	});
});

describe("expect.trainings: one stored training may hold several words (eval 2, part 3)", () => {
	const strength = (trainings: string[], storedTrainings: string[]) =>
		judgeOutcome({ id: "strength-day", message: "m", expect: { stores: [], question: "allowed", trainings } }, observed({ storedTrainings }));

	it("one strength training with three exercises answers three words", () => {
		expect(strength(["pull", "handstand", "push"], ["strength pull ups handstand push ups decline"])).toEqual([]);
	});

	it("a word no stored training holds still fails, even when another word is held", () => {
		expect(strength(["run", "pull"], ["strength pull ups"])).toEqual(["no stored training for run"]);
	});
});
