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

/** Answers the open question, as the chat does, and waits for the reply. */
async function answerWith(text: string): Promise<void> {
	const before = h?.sent.length ?? 0;
	const question = h?.db.prepare("SELECT id, task_id FROM questions WHERE answered_at IS NULL ORDER BY id DESC LIMIT 1").get();
	await h?.runtime().answer(Number(question?.task_id), Number(question?.id), text);
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** The number of stored trainings. */
const stored = (): number => Number(h?.db.prepare("SELECT count(*) AS n FROM trainings").get()?.n);

describe("the answers to a training question", () => {
	it("a comment on a distance question is not a unit: nothing is stored, and the comment is read again", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, quote: "ran 10" }), actions({ action: "none", quote: "ran 10" })], "UTC");
		await train("ran 10", 10);
		await sendQuestion();
		await answerWith("about 10 minutes");
		expect(stored()).toBe(0);
		expect(h.calls.length).toBe(2);
		expect(JSON.stringify(h.calls[1]?.items ?? [])).toContain("about 10 minutes");
	});

	it("a Yes with spaces and capitals is a Yes", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" })], "UTC");
		await train("pull ups 10, 10, 10", 10);
		await sendQuestion();
		await answerWith("  YES ");
		expect(stored()).toBe(1);
	});

	it("the question's buttons are Yes and No for a log, and km and min for a number", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sure: false, quote: "pull ups 10, 10, 10" })], "UTC");
		await train("pull ups 10, 10, 10", 10);
		await sendQuestion();
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.yesLabel);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.noLabel);
	});

	it("the unit buttons are km and min", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, quote: "ran 10" })], "UTC");
		await train("ran 10", 10);
		await sendQuestion();
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.training.texts.unitKm);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.training.texts.unitMin);
	});

	it("an unsure run of 10.0 km asks Log run 10.0 km?, with its decimal kept", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, distanceUnit: "km", sure: false, quote: "ran 10 km" })], "UTC");
		await train("ran 10 km", 10);
		await sendQuestion();
		expect(h.sent[0]).toMatchObject({ text: "Log run 10.0 km?" });
	});

	it("a reply whose actions include a change that cannot be made, and a none, is said as nothing: it is not read again", async () => {
		h = await harness(
			[
				actions({ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote: "ran 5 km" }),
				actions({ action: "change", record: 1, field: "reps", value: 12, quote: "it was 12 reps" }, { action: "none", quote: "it was 12 reps" }),
			],
			"UTC",
		);
		await train("ran 5 km", 10);
		await h.workflows.take(h.message(11, "it was 12 reps", { replyTo: 10 }));
		await waitFor(() => (h?.sent.length ?? 0) > 1);
		expect(h.sent.at(-1)?.text).toBe(CONFIG.training.texts.nothingText);
		expect(h.calls.length).toBe(2);
	});

	it("a sure log and an unsure one in one message: the sure one is logged now, and the unsure one is asked about", async () => {
		h = await harness(
			[
				actions(
					{ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" },
					{ action: "log", sport: "run", distance: 5, distanceUnit: "km", sure: false, quote: "ran 5 km" },
				),
			],
			"UTC",
		);
		await train("pull ups 10, 10, 10 and ran 5 km", 10);
		expect(stored()).toBe(1);
		await sendQuestion();
		expect(h.sent.at(-1)?.text).toBe(`Logged: pull ups 3 × 10.\nLog run 5.0 km?`);
	});
});
