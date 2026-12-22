import { afterEach, describe, expect, it } from "vitest";
import { actions, harness, type Harness, waitFor } from "../../harness.ts";

let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	h = undefined;
});

/** A day, in milliseconds: each training is logged a day after the one before, so "before this one" is clear. */
const DAY = 86_400_000;

/** Sends /train with the words, a day after the last message, and waits for the reply. */
async function train(words: string, messageId: number): Promise<void> {
	await h?.advance(DAY);
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, `/train ${words}`, { command: "train" }));
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** Sends a reply to a message of the chat, and waits for the reply. */
async function replyTo(words: string, messageId: number, to: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, words, { replyTo: to }));
	await waitFor(() => (h?.sent.length ?? 0) > before);
}

/** The text of the last reply. */
const last = (): string => h?.sent.at(-1)?.text ?? "";

/** A run of 10 km in the given time, with a heart rate, as the reader reads it. */
const run = (time: string, hr: number, quote: string) => actions({ action: "log", sport: "run", distance: 10, distanceUnit: "km", time, hr, quote });

/** The reply the local model writes, from the evaluation's facts. */
const reply = (text: string) => ({ reply: text });

describe("the evaluation of a logged training: the comparison with similar sessions, and the goal", () => {
	it("a run after two similar runs: the logged line, then the model's reply to the facts, numbers checked", async () => {
		h = await harness(
			[
				run("57 min", 150, "run 10 km in 57 min, HR 150"),
				run("58 min", 150, "run 10 km in 58 min, HR 150"),
				reply("Your first runs are logged."),
				run("55 min", 142, "run 10 km in 55 min, HR 142"),
				reply("Nice: 15 s per km faster than your usual 5:45."),
			],
			"UTC",
		);
		await train("run 10 km in 57 min, HR 150", 10);
		await train("run 10 km in 58 min, HR 150", 11);
		await train("run 10 km in 55 min, HR 142", 12);
		expect(last()).toBe("Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.\nNice: 15 s per km faster than your usual 5:45.");
		expect(h.reactions.at(-1)?.emoji).toBe("👍");
		const facts = JSON.stringify(h.calls.at(-1)?.items ?? []);
		expect(facts).toContain("pace 5:30 /km, 15 s per km faster than your usual 5:45 over the last 2 runs.");
		expect(facts).toContain("HR 142, 8 lower than your usual 150 over the last 2 runs.");
	});

	it("a number the reply uses that the facts do not have falls back to the facts", async () => {
		h = await harness(
			[
				run("57 min", 150, "run 10 km in 57 min, HR 150"),
				run("58 min", 150, "run 10 km in 58 min, HR 150"),
				reply("Your first runs are logged."),
				run("55 min", 142, "run 10 km in 55 min, HR 142"),
				reply("Faster by 99 s per km."),
				reply("Faster by 98 s per km."),
			],
			"UTC",
		);
		await train("run 10 km in 57 min, HR 150", 10);
		await train("run 10 km in 58 min, HR 150", 11);
		await train("run 10 km in 55 min, HR 142", 12);
		expect(last()).toBe(
			[
				"Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.",
				"distance 10.0 km, about your usual 10.0 km over the last 2 runs.",
				"pace 5:30 /km, 15 s per km faster than your usual 5:45 over the last 2 runs.",
				"HR 142, 8 lower than your usual 150 over the last 2 runs.",
			].join("\n"),
		);
	});

	it("the first run with no history and no goal has no evaluation, and no model call for it", async () => {
		h = await harness([run("55 min", 142, "run 10 km in 55 min, HR 142")], "UTC");
		await train("run 10 km in 55 min, HR 142", 10);
		expect(last()).toBe("Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.");
		expect(h.calls.length).toBe(1);
	});

	it("a superseded training is left out: after a removal, one similar run is one of your first", async () => {
		h = await harness(
			[
				run("57 min", 150, "run 10 km in 57 min, HR 150"),
				run("58 min", 150, "run 10 km in 58 min, HR 150"),
				reply("Your first runs are logged."),
				actions({ action: "remove", record: 1, quote: "no, that run was not done" }),
				run("55 min", 142, "run 10 km in 55 min, HR 142"),
				reply("Your first run is logged."),
			],
			"UTC",
		);
		await train("run 10 km in 57 min, HR 150", 10);
		await train("run 10 km in 58 min, HR 150", 11);
		await replyTo("no, that run was not done", 12, 11);
		expect(last().startsWith("Removed the training of")).toBe(true);
		await train("run 10 km in 55 min, HR 142", 13);
		expect(JSON.stringify(h.calls.at(-1)?.items ?? [])).toContain("This is one of your first runs");
	});

	it("with a goal, the run is compared with the goal's pace, the weeks to go and the longest run", async () => {
		h = await harness(
			[
				{ race: "half marathon", time: "1:45", day: "12 April", quote: "half marathon in 1:45 on 12 April", sure: true },
				run("55 min", 142, "run 10 km in 55 min, HR 142"),
				reply("On track: 16 weeks to go."),
			],
			"UTC",
		);
		await h.workflows.take(h.message(9, "/profile goal half marathon in 1:45 on 12 April", { command: "profile" }));
		await waitFor(() => (h?.sent.length ?? 0) > 0);
		await train("run 10 km in 55 min, HR 142", 10);
		expect(last()).toBe("Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.\nOn track: 16 weeks to go.");
		const facts = JSON.stringify(h.calls.at(-1)?.items ?? []);
		expect(facts).toContain("Goal: half marathon, 16 weeks to go.");
		expect(facts).toContain("This run 5:30 /km, 31 s per km slower than your goal pace.");
		expect(facts).toContain("47% of the half marathon (21.1 km)");
	});
});
