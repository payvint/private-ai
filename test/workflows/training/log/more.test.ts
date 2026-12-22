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

/** Sends a reply to a message of the chat, and waits for the reply or the question. */
async function replyTo(words: string, messageId: number, to: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, words, { replyTo: to }));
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

/** The number of stored trainings that nobody superseded. */
const current = (): number => Number(h?.db.prepare("SELECT count(*) AS n FROM trainings WHERE superseded_by IS NULL").get()?.n);

describe("the reader sees your current trainings, the run and the strength ones", () => {
	it("after a run with heart rate, the next message's context holds the run's distance, time and heart rate", async () => {
		h = await harness(
			[
				actions({ action: "log", sport: "run", distance: 10, distanceUnit: "km", time: "55 min", hr: 142, quote: "run 10 km, 55 min, HR 142" }),
				actions({ action: "none", quote: "pull ups" }),
			],
			"UTC",
		);
		await train("run 10 km, 55 min, HR 142", 10);
		await train("pull ups", 11);
		const context = JSON.stringify(h.calls[1]?.items ?? []);
		expect(context).toContain("run 10 km, 3300 s, HR 142");
	});

	it("a strength training with a load is listed with its exercise, reps and load", async () => {
		h = await harness(
			[
				actions({ action: "log", exercise: "squats", sets: 2, reps: [5], kg: 40, quote: "squats 2x5 at 40 kg" }),
				actions({ action: "none", quote: "tea" }),
			],
			"UTC",
		);
		await train("squats 2x5 at 40 kg", 10);
		await train("tea", 11);
		expect(JSON.stringify(h.calls[1]?.items ?? [])).toContain("squats 2 × 5 at 40 kg");
	});

	it("a hold with no reps is listed in seconds", async () => {
		h = await harness(
			[actions({ action: "log", exercise: "plank", time: "60 s", quote: "plank 60 s" }), actions({ action: "none", quote: "tea" })],
			"UTC",
		);
		await train("plank 60 s", 10);
		await train("tea", 11);
		expect(JSON.stringify(h.calls[1]?.items ?? [])).toContain("plank 60 s");
	});
});

describe("the questions for a change and a removal, and the answers to them", () => {
	it("an unsure removal asks Remove the training of today?, and Yes removes it", async () => {
		h = await harness(
			[actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" }), actions({ action: "remove", record: 1, sure: false, quote: "remove it" })],
			"UTC",
		);
		await train("pull ups 10, 10, 10", 10);
		await replyTo("remove it", 11, 10);
		await sendQuestion();
		expect(h.sent.at(-1)).toMatchObject({ text: "Remove the training of today?" });
		await answerWith(CONFIG.weight.yesLabel);
		expect(last()).toBe("Removed the training of today.");
		expect(current()).toBe(0);
	});

	it("an unsure change asks Change the training of today?, and No changes nothing", async () => {
		h = await harness(
			[
				actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" }),
				actions({ action: "change", record: 1, field: "reps", value: 12, sure: false, quote: "it was 12 reps" }),
			],
			"UTC",
		);
		await train("pull ups 10, 10, 10", 10);
		await replyTo("it was 12 reps", 11, 10);
		await sendQuestion();
		expect(h.sent.at(-1)).toMatchObject({ text: "Change the training of today?" });
		await answerWith(CONFIG.weight.noLabel);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
		expect(current()).toBe(1);
	});

	it("a unit answer of km for a number that is only a time (500) stores nothing", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 500, quote: "ran 500" })], "UTC");
		await train("ran 500", 10);
		await sendQuestion();
		expect(h.sent.at(-1)).toMatchObject({ text: "Is 500 km or 500 min?" });
		await answerWith(CONFIG.training.texts.unitKm);
		expect(current()).toBe(0);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
	});

	it("a comment on a question that is asked again is answered that the training is still unsure", async () => {
		h = await harness(
			[
				actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" }),
				actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" }),
			],
			"UTC",
		);
		await train("pull ups 10, 10, 10", 10);
		await sendQuestion();
		await answerWith("3 sets of 10");
		expect(last()).toBe(CONFIG.training.texts.stillUnsureText);
		expect(current()).toBe(0);
	});
});
