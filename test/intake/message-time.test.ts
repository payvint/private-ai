import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { anchorOf } from "../../src/store/notes.ts";
import { catalogOf } from "../../src/workflows/core/catalog.ts";
import { createTask } from "../../src/store/tasks.ts";
import { recordWeight, weightsSince } from "../../src/store/weights.ts";
import type { WorkflowDeps } from "../../src/workflows/core/deps.ts";
import { effectsFor } from "../../src/workflows/core/effects.ts";
import { fakeLog, testDatabase, waitFor } from "../channels/telegram/fakes.ts";
import { harness, type Harness, part } from "../workflows/harness.ts";

const BERLIN = "Europe/Berlin";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * The ops of the catalog, over a database and a clock, and an op context with the real effects. The gateway and the runtime are
 * not used by these ops.
 */
function opsAt(db: DatabaseSync, nowIso: string, zone?: string) {
	const deps: WorkflowDeps = {
		db,
		log: fakeLog(),
		gateway: () => {
			throw new Error("no model in this test");
		},
		now: () => new Date(nowIso),
		ports: {},
		runtime: () => {
			throw new Error("no runtime in this test");
		},
		zone,
	};
	const ops = catalogOf(deps);
	return {
		get: (name: string) => ops.get(name),
		context: (task: number, input: unknown, step = "op") => ({ task, input, step, effects: effectsFor(deps, task, step) }),
	};
}

describe("a message's time: the log is timed when you sent it, in your local day", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	function storedAt(): string | undefined {
		const row = h.db.prepare("SELECT measured_at FROM weights ORDER BY id LIMIT 1").get();
		return row === undefined ? undefined : String(row.measured_at);
	}

	it("a weight sent at 07:00 and handled at 19:00 is stored at 07:00", async () => {
		h = await harness(
			[{ sure: true, parts: [part("weight", "154 lb")], alternatives: [] }, { actions: [{ sure: true, action: "log", value: 154, unit: "lb", quote: "154 lb" }] }],
			BERLIN,
		);
		await h.advance(11 * HOUR);
		await h.workflows.take(h.message(11, "154 lb", { sentAt: "2026-12-15T07:00:00.000Z" }));
		await waitFor(() => h.sent.length === 1);
		expect(storedAt()).toBe("2026-12-15T07:00:00.000Z");
		expect(h.sent[0]?.text).toBe("Got it: 69.9 kg today");
	});

	it("a weight sent at 23:50 and handled at 00:10 counts in the previous local day, and the reply says yesterday", async () => {
		// 23:50 in Berlin is 22:50 UTC. Handled at 00:10 in Berlin, which is 23:10 UTC.
		h = await harness(
			[{ sure: true, parts: [part("weight", "154 lb")], alternatives: [] }, { actions: [{ sure: true, action: "log", value: 154, unit: "lb", quote: "154 lb" }] }],
			BERLIN,
		);
		await h.advance(15 * HOUR + 10 * MINUTE);
		await h.workflows.take(h.message(12, "154 lb", { sentAt: "2026-12-15T22:50:00.000Z" }));
		await waitFor(() => h.sent.length === 1);
		expect(storedAt()).toBe("2026-12-15T22:50:00.000Z");
		expect(h.sent[0]?.text).toBe("Got it: 69.9 kg yesterday");
	});

	it("the working note's minutes count from when the message was sent, so the trend task is anchored there", async () => {
		h = await harness([{ reply: "x" }], BERLIN);
		await h.workflows.take(h.message(14, "/trend weight", { command: "trend", sentAt: "2026-12-15T06:30:00.000Z" }));
		const origin = h.db.prepare("SELECT task_id FROM task_messages WHERE role = 'origin'").get();
		expect(origin).toBeDefined();
		expect(anchorOf(h.db, String(origin?.task_id))?.at).toBe("2026-12-15T06:30:00.000Z");
	});

});

describe("the trend window and a store without a sent time, on the store itself", () => {
	it("the trend window counts back from when the message was sent, not from now", async () => {
		const db = testDatabase().db;
		const seeded: Array<[string, string, number]> = [
			["901", "2026-12-08T09:00:00.000Z", 70.0],
			["902", "2026-12-14T08:00:00.000Z", 70.4],
		];
		for (const [task, at, kg] of seeded) {
			createTask(db, { id: task, plan: {}, at });
			recordWeight(db, { task, at, kg });
		}
		const now = "2026-12-15T10:00:00.000Z";
		// Sent at 08:00 on the 15th: the window opens at 08:00 on the 8th, so the weight of the 8th at 09:00 counts.
		const ops = opsAt(db, now);
		const compute = ops.get("trend.compute");
		const sent = await compute?.run(ops.context(1, { sentAt: "2026-12-15T08:00:00.000Z" }), {});
		expect(sent).toMatchObject({ count: 2, average: "70.2" });
		// With no sent time, the window opens at 10:00 on the 8th, so that weight is left out.
		const fromNow = await compute?.run(ops.context(1, {}), {});
		expect(fromNow).toMatchObject({ count: 1, average: "70.4" });
		expect(weightsSince(db, "2026-12-08T08:00:00.000Z")).toHaveLength(2);
		db.close();
	});

	it("a weight task input without a sent time still works: it is stored at now", async () => {
		const db = testDatabase().db;
		createTask(db, { id: "950", plan: {}, at: "2026-12-15T08:00:00.000Z" });
		const ops = opsAt(db, "2026-12-15T19:00:00.000Z");
		const outcome = await ops.get("weight.store")?.run(ops.context(950, { chatId: 1, messageId: 2 }), { value: 70, unit: "kg" });
		expect(outcome).toEqual({ kg: "70.0" });
		expect(weightsSince(db, "2026-12-15T00:00:00.000Z")[0]?.at).toBe("2026-12-15T19:00:00.000Z");
		db.close();
	});
});
