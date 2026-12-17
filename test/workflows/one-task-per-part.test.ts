import { afterEach, describe, expect, it } from "vitest";
import { waitFor } from "../channels/telegram/fakes.ts";
import { harness, type Harness, part } from "./harness.ts";

/** The message id of the bot's first reply that starts with a text: the fake chat numbers its sends from 1001. */
function idOf(h: Harness, prefix: string): number {
	const index = h.sent.findIndex((sent) => sent.text.startsWith(prefix));
	if (index < 0) throw new Error(`no reply starts with ${prefix}`);
	return 1001 + index;
}

describe("one task per part (ticket 43)", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	/**
	 * "70.2 kg, and how's my weight going?" is not stored at once: the words after the weight are not on the clear-weight list, so the
	 * reading asks "Is this your body weight?". A yes splits it: the weight and the trend start as their own tasks, each replying to the message.
	 */
	it("a weight and a question in one message: after the yes, two tasks, each replying to the message", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true }), part("question or request", "and how's my weight going?")], alternatives: [] },
			{ verdict: "body" },
			{ reply: "Here is your trend." },
		]);
		await h.workflows.take(h.message(20, "70.2 kg, and how's my weight going?"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(h.sent[0]?.text).toBe("Is this your body weight?");
		await h.workflows.take(h.message(21, "yes"));
		await waitFor(() => h.sent.length === 4);
		const origins = h.db.prepare("SELECT kind, message_id FROM task_messages WHERE role = 'origin' ORDER BY kind").all();
		expect(origins).toEqual([
			{ kind: "trend@2", message_id: 20 },
			{ kind: "weight@1", message_id: 20 },
		]);
		const replies = h.sent
			.filter((sent) => sent.replyTo === 20 && sent.text !== "Is this your body weight?")
			.map((sent) => sent.text)
			.sort();
		// The trend reply is the model's sentence, then code's list of the stored weights.
		expect(replies).toEqual(["Got it: 70.2 kg today", expect.stringMatching(/^Here is your trend\.\n\nYour weights, last 7 days:\n/)]);
	});

	it("a reply to the weight's reply joins the weight task, and a reply to the trend's reply is read as a new message", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true }), part("question or request", "and how's my weight going?")], alternatives: [] },
			{ verdict: "body" },
			{ reply: "Here is your trend." },
			{ change: "replace", value: 72, unit: "kg" },
			{ sure: true, parts: [part("feedback", "thanks")], alternatives: [] },
		]);
		await h.workflows.take(h.message(20, "70.2 kg, and how's my weight going?"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		await h.workflows.take(h.message(21, "yes"));
		await waitFor(() => h.sent.length === 4);

		await h.workflows.take(h.message(22, "no, 72.0", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 5);
		expect(h.sent[4]).toMatchObject({ text: "Changed: 72.0 kg today", replyTo: 22 });

		await h.workflows.take(h.message(23, "thanks", { replyTo: idOf(h, "Here is your trend") }));
		await waitFor(() => h.sent.length === 6);
		expect(h.decisions("binding").at(-1)).toMatchObject({ detail: { rule: "reply" } });
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%weight-amend@1%'").get()?.n).toBe(1);
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%reading@1%'").get()?.n).toBe(2);
	});
});
