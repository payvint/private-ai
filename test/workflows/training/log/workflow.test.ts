import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../../src/config.ts";
import { actions, harness, type Harness, waitFor } from "../../harness.ts";

let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	h = undefined;
});

/** Sends /train with the words, and waits for the reply. */
async function train(words: string, messageId: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, `/train ${words}`, { command: "train" }));
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** Sends a reply to a message of the chat (a change or a removal), and waits for the reply. */
async function replyTo(words: string, messageId: number, to: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, words, { replyTo: to }));
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** The text of the last reply. */
const last = (): string => h?.sent.at(-1)?.text ?? "";

/** The stored trainings, in order: the task, the sport, the values, and the task that superseded each one. */
function rows(): Array<Record<string, unknown>> {
	return (h?.db
		.prepare("SELECT task_id, done_at, sport, distance_km, seconds, hr, superseded_by FROM trainings ORDER BY id")
		.all()
		.map((row) => ({ ...row })) ?? []) as Array<Record<string, unknown>>;
}

/** The stored sets, in order, with their exercise's name. */
function setRows(): Array<Record<string, unknown>> {
	return (h?.db
		.prepare("SELECT exercises.name, training_sets.n, training_sets.reps, training_sets.kg, training_sets.seconds FROM training_sets JOIN exercises ON exercises.id = training_sets.exercise_id ORDER BY training_sets.training_id, training_sets.n")
		.all()
		.map((row) => ({ ...row })) ?? []) as Array<Record<string, unknown>>;
}

describe("/train logs a training from the words", () => {
	it("pull ups 10, 10, 10: one strength training with three sets, and the reply says it", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" })], "UTC");
		await train("pull ups 10, 10, 10", 10);
		expect(last()).toBe("Logged: pull ups 3 × 10.");
		expect(h.reactions.at(-1)?.emoji).toBe(CONFIG.telegram.reactions.success);
		expect(rows()).toEqual([expect.objectContaining({ task_id: expect.any(String), sport: "strength", superseded_by: null })]);
		expect(setRows()).toEqual([
			{ name: "pull ups", n: 1, reps: 10, kg: null, seconds: null },
			{ name: "pull ups", n: 2, reps: 10, kg: null, seconds: null },
			{ name: "pull ups", n: 3, reps: 10, kg: null, seconds: null },
		]);
	});

	it("squats 3x10 at 60 kg: three sets of ten at 60 kg, from the model's sets and reps", async () => {
		h = await harness([actions({ action: "log", exercise: "squats", sets: 3, reps: [10], kg: 60, quote: "squats 3x10 at 60 kg" })], "UTC");
		await train("squats 3x10 at 60 kg", 10);
		expect(last()).toBe("Logged: squats 3 × 10 at 60 kg.");
		expect(setRows()).toHaveLength(3);
		expect(setRows()[0]).toEqual({ name: "squats", n: 1, reps: 10, kg: 60, seconds: null });
	});

	it("a bench press with its load and no reps: the load is kept, and the reply names no seconds", async () => {
		h = await harness([actions({ action: "log", exercise: "bench press", kg: 120, quote: "bench press 120 kg" })], "UTC");
		await train("bench press 120 kg", 10);
		expect(last()).toBe("Logged: bench press at 120 kg.");
	});

	it("easy run 10 km, 55 min, HR 142: a run with its distance, time, pace and heart rate", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, distanceUnit: "km", time: "55 min", hr: 142, quote: "easy run 10 km, 55 min, HR 142" })], "UTC");
		await train("easy run 10 km, 55 min, HR 142", 10);
		expect(last()).toBe("Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.");
		expect(rows()).toEqual([expect.objectContaining({ sport: "run", distance_km: 10, seconds: 3300, hr: 142 })]);
	});

	it("rode 40 km in 1h30: a ride with its speed, and no heart rate", async () => {
		h = await harness([actions({ action: "log", sport: "ride", distance: 40, distanceUnit: "km", time: "1h30", quote: "rode 40 km in 1h30" })], "UTC");
		await train("rode 40 km in 1h30", 10);
		expect(last()).toBe("Logged: ride 40.0 km in 1:30:00 (26.7 km/h).");
		expect(rows()).toEqual([expect.objectContaining({ sport: "ride", seconds: 5400, hr: null })]);
	});

	it("yesterday I ran 10 km: the run is stored at yesterday's time, not now", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, distanceUnit: "km", day: "yesterday", quote: "ran 10 km" })], "UTC");
		await train("yesterday I ran 10 km", 10);
		expect(last()).toBe("Logged: run 10.0 km.");
		expect(String(rows()[0]?.done_at).startsWith("2026-12-14")).toBe(true);
	});

	it("a day code cannot read is not guessed: the run is not logged", async () => {
		h = await harness([actions({ action: "log", sport: "run", distance: 10, distanceUnit: "km", day: "a while ago", quote: "ran 10 km" })], "UTC");
		await train("ran 10 km a while ago", 10);
		expect(rows()).toEqual([]);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
	});

	it("a number that is not in the words is not stored", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 11], quote: "pull ups 10" })], "UTC");
		await train("pull ups 10", 10);
		expect(rows()).toEqual([]);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
	});

	it("an implausible load (1000 kg) is not stored", async () => {
		h = await harness([actions({ action: "log", exercise: "bench press", kg: 1000, reps: [1], quote: "bench press 1000 kg" })], "UTC");
		await train("bench press 1000 kg", 10);
		expect(rows()).toEqual([]);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
	});

	it("the model's reps that differ from the words are corrected to the words, and the correction is logged", async () => {
		h = await harness([actions({ action: "log", exercise: "pull ups", reps: [10, 10], quote: "pull ups 10, 10, 10" })], "UTC");
		await train("pull ups 10, 10, 10", 10);
		expect(setRows()).toHaveLength(3);
		expect(h.logEvents.map((event) => event.code)).toContain("training.corrected.reps_differ");
		expect(h.logEvents.map((event) => event.code)).toContain("training.log");
	});

	it("a model that gives no answer is logged as no reading, and nothing is stored", async () => {
		h = await harness(["", "", "", ""], "UTC");
		await train("pull ups 10", 10);
		expect(rows()).toEqual([]);
		expect(h.logEvents.map((event) => event.code)).toContain("training.none.no_reading");
	});

	it("two cardio sessions in one message: both are stored, and the reply has a line for each", async () => {
		h = await harness(
			[
				actions(
					{ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote: "ran 5 km" },
					{ action: "log", sport: "swim", distance: 1, distanceUnit: "km", quote: "swam 1 km" },
				),
			],
			"UTC",
		);
		await train("ran 5 km, swam 1 km", 10);
		expect(rows()).toHaveLength(2);
		expect(last()).toBe("Logged: run 5.0 km.\nLogged: swim 1.0 km.");
	});
});

describe("a reply to a training's message changes or removes it", () => {
	it("it was 12 reps, as a reply: the training is stored again with 12 reps, and the old one is superseded", async () => {
		h = await harness(
			[
				actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" }),
				actions({ action: "change", record: 1, field: "reps", value: 12, quote: "it was 12 reps" }),
			],
			"UTC",
		);
		await train("pull ups 10, 10, 10", 10);
		await replyTo("it was 12 reps", 11, 10);
		expect(last()).toBe("Updated the training of today.");
		expect(rows()).toHaveLength(2);
		expect(rows()[0]?.superseded_by).not.toBeNull();
		expect(setRows().slice(3).map((set) => set.reps)).toEqual([12, 12, 12]);
	});

	it("ran 5 km then pull ups 10, 10, 10: a run and a lift are two trainings, and the reply has a line for each", async () => {
		h = await harness(
			[
				actions(
					{ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote: "ran 5 km" },
					{ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" },
				),
			],
			"UTC",
		);
		await train("ran 5 km then pull ups 10, 10, 10", 10);
		expect(rows()).toHaveLength(2);
		expect(rows().map((row) => row.sport)).toEqual(["run", "strength"]);
		expect(last()).toBe("Logged: run 5.0 km.\nLogged: pull ups 3 × 10.");
	});

	it("a change of the second training of a message changes only that training, as a reply", async () => {
		h = await harness(
			[
				actions(
					{ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote: "ran 5 km" },
					{ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" },
				),
				actions({ action: "change", record: 2, field: "distance", value: 6, quote: "it was 6 km" }),
			],
			"UTC",
		);
		await train("ran 5 km then pull ups 10, 10, 10", 10);
		await replyTo("it was 6 km", 11, 10);
		expect(last()).toBe("Updated the training of today.");
		expect(rows()).toHaveLength(3);
		expect(rows().map((row) => row.superseded_by === null)).toEqual([false, true, true]);
		expect(rows()[2]).toMatchObject({ sport: "run", distance_km: 6 });
		expect(setRows()).toHaveLength(3);
	});

	it("a removal, as a reply: the training is superseded with no replacement", async () => {
		h = await harness(
			[
				actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" }),
				actions({ action: "remove", record: 1, quote: "remove it" }),
			],
			"UTC",
		);
		await train("pull ups 10, 10, 10", 10);
		await replyTo("remove it", 11, 10);
		expect(last()).toBe("Removed the training of today.");
		expect(rows()).toHaveLength(1);
		expect(rows()[0]?.superseded_by).not.toBeNull();
	});

	it("a change of a training that was not shown is none: nothing is changed", async () => {
		h = await harness(
			[actions({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" }), actions({ action: "change", record: 4, field: "reps", value: 12, quote: "it was 12 reps" })],
			"UTC",
		);
		await train("pull ups 10, 10, 10", 10);
		await replyTo("it was 12 reps", 11, 10);
		expect(rows()).toHaveLength(1);
		expect(rows()[0]?.superseded_by).toBeNull();
	});

	it("a reps change on a run is none: a run has no reps", async () => {
		h = await harness(
			[
				actions({ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote: "ran 5 km" }),
				actions({ action: "change", record: 1, field: "reps", value: 12, quote: "it was 12 reps" }),
			],
			"UTC",
		);
		await train("ran 5 km", 10);
		await replyTo("it was 12 reps", 11, 10);
		expect(rows()).toHaveLength(1);
		expect(last()).toBe(CONFIG.training.texts.nothingText);
	});
});
