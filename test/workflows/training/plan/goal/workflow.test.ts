import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import { getMemory, memoryVersions } from "../../../../../src/store/memory.ts";
import { harness, type Harness, waitFor } from "../../../harness.ts";

const TEXTS = CONFIG.training.texts;

let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	h = undefined;
});

/** A goal the model reads: its fields, with the quote the test gives. */
const goalReading = (fields: Record<string, unknown>) => ({ sure: true, ...fields });

/** Sends /profile with the words, and waits until the reply or the question is out. */
async function profile(words: string, messageId: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, `/profile ${words}`.trimEnd(), { command: "profile" }));
	await waitFor(() => (h?.sent.length ?? 0) > before || Number(h?.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n) > 0);
}

/** Sends the question to the chat with its buttons, as the sweep does. */
async function sendQuestion(): Promise<void> {
	await waitFor(() => h?.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n === 1);
	await h?.sweep();
}

/** Answers the open question, as the chat does, and waits for the reply. */
async function answerWith(text: string): Promise<void> {
	const before = h?.sent.length ?? 0;
	const question = h?.db.prepare("SELECT id, task_id FROM questions WHERE answered_at IS NULL ORDER BY id DESC LIMIT 1").get();
	await h?.runtime().answer(Number(question?.task_id), Number(question?.id), text);
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** The text of the last reply. */
const last = (): string => h?.sent.at(-1)?.text ?? "";

/** The stored goal, as the profile keeps it, or undefined. */
const goal = () => (h === undefined ? undefined : getMemory(h.db, "profile.goal"));

describe("/profile goal sets your goal from the words", () => {
	it("half marathon in 1:45 on 12 April: the goal is stored privately with its time and day, and the reply says it", async () => {
		h = await harness([goalReading({ race: "half marathon", time: "1:45", day: "12 April", quote: "half marathon in 1:45 on 12 April" })], "UTC");
		await profile("goal half marathon in 1:45 on 12 April", 10);
		expect(last()).toBe("Your goal: half marathon (21.1 km) in 1:45:00 on 12 April 2027, 16 weeks from now.");
		expect(h.reactions.at(-1)?.emoji).toBe(CONFIG.telegram.reactions.success);
		expect(goal()).toEqual(expect.objectContaining({ kind: "fact", label: "private" }));
		expect(JSON.parse(goal()?.body ?? "{}")).toEqual({ race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" });
	});

	it("a goal with no time and no day is stored without them, and the reply leaves them out", async () => {
		h = await harness([goalReading({ race: "half marathon", quote: "half marathon" })], "UTC");
		await profile("goal half marathon", 10);
		expect(last()).toBe("Your goal: half marathon (21.1 km).");
		expect(JSON.parse(goal()?.body ?? "{}")).toEqual({ race: "half marathon", distanceKm: 21.0975 });
	});

	it("a time that is 1:45 for 5 km is neither reading in the pace range: the question asks which, with the two readings", async () => {
		h = await harness([goalReading({ race: "5k", time: "1:45", quote: "5k in 1:45" })], "UTC");
		await profile("goal 5k in 1:45", 10);
		await sendQuestion();
		expect(h.sent[0]?.text).toBe("Is it 1 h 45 min or 1 min 45 s?");
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("1 min 45 s");
		await answerWith("1 h 45 min");
		expect(last()).toBe("Your goal: 5k in 1:45:00.");
		expect(JSON.parse(goal()?.body ?? "{}")).toEqual({ race: "5k", distanceKm: 5, seconds: 6300 });
	});

	it("an unsure goal asks first, and Yes stores it", async () => {
		h = await harness([goalReading({ race: "half marathon", time: "1:45", day: "12 April", sure: false, quote: "half marathon in 1:45 on 12 April" })], "UTC");
		await profile("goal half marathon in 1:45 on 12 April", 10);
		await sendQuestion();
		expect(h.sent[0]?.text).toBe("Set your goal to half marathon (21.1 km) in 1:45:00 on 12 April 2027?");
		expect(goal()).toBeUndefined();
		await answerWith("Yes");
		expect(last()).toBe("Your goal: half marathon (21.1 km) in 1:45:00 on 12 April 2027, 16 weeks from now.");
	});

	it("an unsure goal that is answered No is not set", async () => {
		h = await harness([goalReading({ race: "10k", sure: false, quote: "10k" })], "UTC");
		await profile("goal 10k", 10);
		await sendQuestion();
		await answerWith("No");
		expect(goal()).toBeUndefined();
		expect(last()).toBe(CONFIG.training.texts.goalNothingText);
	});

	it("a day that is past is refused: nothing is set, and the reply says why", async () => {
		h = await harness([goalReading({ race: "10k", day: "yesterday", quote: "10k on yesterday" })], "UTC");
		await profile("goal 10k on yesterday", 10);
		expect(last()).toBe(CONFIG.training.texts.goalBadDayText);
		expect(goal()).toBeUndefined();
	});

	it("a time or a race that is not in the words is refused, and nothing is set", async () => {
		h = await harness([goalReading({ race: "10k", time: "1:50", quote: "10k in 1:50" })], "UTC");
		await profile("goal 10k in 1:45", 10);
		expect(last()).toBe(CONFIG.training.texts.goalNotSetText);
		expect(goal()).toBeUndefined();
	});

	it("a new goal is a new version, and the old one is kept", async () => {
		h = await harness(
			[
				goalReading({ race: "half marathon", time: "1:45", day: "12 April", quote: "half marathon in 1:45 on 12 April" }),
				goalReading({ race: "10k", time: "45:00", quote: "10k in 45:00" }),
			],
			"UTC",
		);
		await profile("goal half marathon in 1:45 on 12 April", 10);
		await profile("goal 10k in 45:00", 11);
		expect(last()).toBe("Your goal: 10k in 45:00.");
		const versions = memoryVersions(h.db, "profile.goal");
		expect(versions.map((item) => item.version)).toEqual([1, 2]);
		expect(JSON.parse(versions[0]?.body ?? "{}")).toEqual({ race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" });
		expect(JSON.parse(goal()?.body ?? "{}")).toEqual({ race: "10k", distanceKm: 10, seconds: 2700 });
	});
});

describe("/profile shows your goal, and asks the model for nothing", () => {
	it("/profile and /profile goal with no words show that there is no goal yet, with no model call", async () => {
		h = await harness([], "UTC");
		await profile("", 10);
		expect(last()).toBe(`${CONFIG.training.texts.goalNoneText}\n${CONFIG.training.brief.texts.fieldsUnanswered}`);
		await profile("goal", 11);
		expect(last()).toBe(`${CONFIG.training.texts.goalNoneText}\n${CONFIG.training.brief.texts.fieldsUnanswered}`);
		expect(h.calls.length).toBe(0);
	});

	it("after a goal is set, /profile shows it, from the stored goal and today's weeks", async () => {
		h = await harness([goalReading({ race: "half marathon", time: "1:45", day: "12 April", quote: "half marathon in 1:45 on 12 April" })], "UTC");
		await profile("goal half marathon in 1:45 on 12 April", 10);
		await profile("", 11);
		expect(last()).toBe(`Your goal: half marathon (21.1 km) in 1:45:00 on 12 April 2027, 16 weeks from now.\n${CONFIG.training.brief.texts.fieldsUnanswered}`);
		expect(h.calls.length).toBe(1);
	});
});

describe("a reading the model gives no answer to", () => {
	it("sets nothing, says so, and logs the decision as none", async () => {
		h = await harness(["nope", "nope", "nope", "nope", "nope", "nope"], "UTC");
		await profile("10k", 1);
		expect(last()).toBe(TEXTS.goalNotSetText);
		expect(h.logEvents.map((event) => event.code)).toContain("goal.none");
		expect(h.logEvents.find((event) => event.code === "goal.none")).toMatchObject({ level: "info", component: "intake" });
		expect(getMemory(h.db, "profile.goal")).toBeUndefined();
	});
});
