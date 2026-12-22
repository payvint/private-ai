import { afterEach, describe, expect, it } from "vitest";
import { waitFor } from "../../channels/telegram/fakes.ts";
import { byShape, harness, type Harness, part } from "../../workflows/harness.ts";

/** The message id of the bot's first reply that starts with a text: the fake chat numbers its sends from 1001. */
function idOf(h: Harness, prefix: string): number {
	const index = h.sent.findIndex((sent) => sent.text.startsWith(prefix));
	if (index < 0) throw new Error(`no reply starts with ${prefix}`);
	return 1001 + index;
}

describe("one task per part (ticket 43, ticket 51)", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	/**
	 * "70.2 kg, and how's my weight going?" is two parts: the weight starts a weight reader and the question starts the trend. Each
	 * replies to the message on its own.
	 */
	it("a weight and a question in one message: two tasks, each replying to the message", async () => {
		const route = [{ sure: true, parts: [part("weight", "70.2 kg"), part("question or request", "how's my weight going?")], alternatives: [] }];
		const reader = [{ actions: [{ sure: true, action: "log", value: 70.2, unit: "kg", quote: "70.2 kg" }] }];
		h = await harness(byShape(route, reader));
		await h.workflows.take(h.message(20, "70.2 kg, and how's my weight going?"));
		await waitFor(() => h.sent.length === 2);
		const origins = h.db.prepare("SELECT kind, message_id FROM task_messages WHERE role = 'origin' ORDER BY kind").all();
		expect(origins).toEqual([
			{ kind: "trend@2", message_id: 20 },
			{ kind: "weight@2", message_id: 20 },
		]);
		// The trend and the weight reader run at once, so the trend may not list the weight just logged: only its first line is checked here.
		const replies = h.sent.map((sent) => sent.text).sort();
		expect(replies).toEqual(["Got it: 70.2 kg today", expect.stringMatching(/^Here is your trend\./)]);
	});

	it("a reply to the weight's reply joins the weight task, and a reply to the trend's reply is read as a new message", async () => {
		const route = [
			{ sure: true, parts: [part("weight", "70.2 kg"), part("question or request", "how's my weight going?")], alternatives: [] },
			{ sure: true, parts: [part("feedback", "thanks")], alternatives: [] },
		];
		const reader = [{ actions: [{ sure: true, action: "log", value: 70.2, unit: "kg", quote: "70.2 kg" }] }, { actions: [{ sure: true, action: "change", record: 1, value: 72, quote: "no, 72.0" }] }];
		h = await harness(byShape(route, reader));
		await h.workflows.take(h.message(20, "70.2 kg, and how's my weight going?"));
		await waitFor(() => h.sent.length === 2);

		await h.workflows.take(h.message(22, "no, 72.0", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "Changed: 72.0 kg today", replyTo: 22 });

		await h.workflows.take(h.message(23, "thanks", { replyTo: idOf(h, "Here is your trend") }));
		await waitFor(() => h.sent.length === 4);
		expect(h.decisions("binding").at(-1)).toMatchObject({ detail: { rule: "reply" } });
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%weight@2%'").get()?.n).toBe(2);
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%reading@1%'").get()?.n).toBe(2);
	});
});
