import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../../src/config.ts";
import { actions, harness, type Harness, waitFor } from "../../harness.ts";

let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	h = undefined;
});

/** Sends /train with the words, and waits until the reply or the question is out. */
async function train(words: string, messageId: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, `/train ${words}`, { command: "train" }));
	await waitFor(() => (h?.sent.length ?? 0) > before || Number(h?.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n) > 0);
}

/** Sends the question to the chat with its buttons, as the sweep does. */
async function sendQuestion(): Promise<void> {
	await waitFor(() => h?.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n === 1);
	await h?.sweep();
}

/** Answers the open question, as the chat does: a button's words, or what you typed. */
async function answerWith(text: string): Promise<void> {
	const before = h?.sent.length ?? 0;
	const question = h?.db.prepare("SELECT id, task_id FROM questions WHERE answered_at IS NULL ORDER BY id DESC LIMIT 1").get();
	await h?.runtime().answer(Number(question?.task_id), Number(question?.id), text);
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** The text of the last reply. */
const last = (): string => h?.sent.at(-1)?.text ?? "";

/** The number of stored trainings. */
const stored = (): number => Number(h?.db.prepare("SELECT count(*) AS n FROM trainings").get()?.n);

describe("a training the model is not sure of asks first", () => {
	it("an unsure log asks Log ... ? with Yes and No, and Yes stores it", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" })], "UTC");
		await train("pull ups 10, 10, 10", 10);
		await sendQuestion();
		expect(h.sent[0]).toMatchObject({ text: "Log pull ups 3 × 10?" });
		expect(stored()).toBe(0);
		await answerWith(CONFIG.weight.yesLabel);
		expect(last()).toBe("Logged: pull ups 3 × 10.");
		expect(stored()).toBe(1);
	});

	it("an unsure log that gets No stores nothing and says so", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" })], "UTC");
		await train("pull ups 10, 10, 10", 10);
		await sendQuestion();
		await answerWith(CONFIG.weight.noLabel);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
		expect(stored()).toBe(0);
	});

	it("a distance with no unit asks Is 10 km or 10 min?, and km logs it as a distance", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, quote: "ran 10" })], "UTC");
		await train("ran 10", 10);
		await sendQuestion();
		expect(h.sent[0]).toMatchObject({ text: "Is 10 km or 10 min?" });
		await answerWith(CONFIG.training.texts.unitKm);
		expect(last()).toBe("Logged: run 10.0 km.");
		expect(stored()).toBe(1);
	});

	it("a distance with no unit, answered min, is logged as the time: 10 minutes", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, quote: "ran 10" })], "UTC");
		await train("ran 10", 10);
		await sendQuestion();
		await answerWith(CONFIG.training.texts.unitMin);
		expect(last()).toBe("Logged: run in 10:00.");
		expect(h.db.prepare("SELECT seconds, distance_km FROM trainings").get()).toEqual({ seconds: 600, distance_km: null });
	});

	it("a number with no unit that fits neither unit is not asked about: nothing is stored", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 5000, quote: "ran 5000" })], "UTC");
		await train("ran 5000", 10);
		expect(stored()).toBe(0);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
		expect(h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n).toBe(0);
	});

	it("a comment on the question is read again as a new training, once", async () => {
		h = await harness(
			[actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" }), actions({ action: "none", quote: "swam it" })],
			"UTC",
		);
		await train("pull ups 10, 10, 10", 10);
		await sendQuestion();
		await answerWith("swam it, 1500 m");
		await waitFor(() => h?.calls.length === 2);
		expect(h.calls.length).toBe(2);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
		expect(stored()).toBe(0);
	});

	it("no answer in time logs nothing, and says so", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" })], "UTC");
		await train("pull ups 10, 10, 10", 10);
		await sendQuestion();
		h.advance(CONFIG.intake.answerMinutes * 60_000 + 1000);
		await h.sweep();
		await waitFor(() => last() === CONFIG.intake.expiredText);
		expect(stored()).toBe(0);
	});
});

describe("a sure log next to an unsure one in the same message", () => {
	it("the sure log is stored and its reply goes out, and the question about the unsure one is still asked", async () => {
		h = await harness(
			[
				actions(
					{ action: "log", sport: "run", distance: 10, distanceUnit: "km", quote: "ran 10" },
					{ action: "log", exercise: "handstand", reps: [10], sure: false, quote: "handstand 10" },
				),
			],
			"UTC",
		);
		await train("ran 10 and handstand 10", 30);
		await sendQuestion();
		expect(stored()).toBe(1);
		expect(h.sent.some((message) => message.text.includes("run"))).toBe(true);
		expect(h.sent.some((message) => message.text.includes("handstand"))).toBe(true);
	});
});

describe("strength lines of one message are one training, held as one question (eval part 5)", () => {
	const message = "pull ups 10, 10, 10 - did well\nhandstand 10 * 15 sec\npush ups decline 15, 15, last one was very hard";
	const modelLines = () =>
		actions(
			{ action: "log", exercise: "pull ups", reps: [10, 10, 10], sets: 3, quote: "pull ups 10, 10, 10" },
			{ action: "log", exercise: "handstand", reps: [10], time: "15 sec", sure: false, quote: "handstand 10 * 15 sec" },
			{ action: "log", exercise: "push ups decline", reps: [15, 15], sets: 2, quote: "push ups decline 15, 15" },
		);
	const storedSets = (): number => Number(h?.db.prepare("SELECT count(*) AS n FROM training_sets").get()?.n);

	it("an unsure handstand holds all three lines: the question names them, Yes stores all fifteen sets", async () => {
		h = await harness([modelLines()], "UTC");
		await train(message, 10);
		await sendQuestion();
		expect(h.sent.at(-1)).toMatchObject({ text: "Log pull ups 3 × 10; handstand 10 × 15 s; push ups decline 2 × 15?" });
		expect(stored()).toBe(0);
		await answerWith(CONFIG.weight.yesLabel);
		expect(stored()).toBe(1);
		expect(storedSets()).toBe(15);
	});

	it("the same question with No stores nothing: no training and no set", async () => {
		h = await harness([modelLines()], "UTC");
		await train(message, 10);
		await sendQuestion();
		await answerWith(CONFIG.weight.noLabel);
		expect(stored()).toBe(0);
		expect(storedSets()).toBe(0);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
	});
});
