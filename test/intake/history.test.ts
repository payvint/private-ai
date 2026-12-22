import { afterEach, describe, expect, it } from "vitest";
import { recentHistory } from "../../src/store/history.ts";
import { waitFor } from "../channels/telegram/fakes.ts";
import { harness, type Harness, part, START } from "../workflows/harness.ts";

describe("the chat history, written by a workflow run", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.close();
	});

	it("after a weight is logged, the history holds your message and the bot's reply, in that order", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70.2 kg")], alternatives: [] },
			{ actions: [{ sure: true, action: "log", value: 70.2, unit: "kg", quote: "70.2 kg" }] },
		]);
		await h.workflows.take(h.message(11, "70.2 kg"));
		await waitFor(() => h.sent.length === 1);
		const entries = recentHistory(h.db, 1, { now: new Date(START) });
		expect(entries.map((entry) => [entry.fromYou, entry.text])).toEqual([
			[true, "70.2 kg"],
			[false, "Got it: 70.2 kg today"],
		]);
	});
});
