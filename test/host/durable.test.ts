import { MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { type Clock, openSpike, type Spike } from "../../src/host/durable.ts";

/**
 * A clock the test moves by hand. Timers fire when the clock passes them, as the Harness asks. `crash` drops every
 * timer, as a process that died would: the Harness that set them is not closed, only left behind.
 */
function fakeClock(start: number) {
	let now = start;
	let timers: Array<{ at: number; run: () => void; cancelled: boolean }> = [];
	const clock: Clock = {
		now: () => now,
		setTimer: (run, delayMs) => {
			const timer = { at: now + delayMs, run, cancelled: false };
			timers.push(timer);
			return () => {
				timer.cancelled = true;
			};
		},
	};
	const advance = async (ms: number): Promise<void> => {
		now += ms;
		for (const timer of timers.filter((item) => !item.cancelled && item.at <= now)) {
			timer.cancelled = true;
			timer.run();
		}
		await settle();
	};
	const crash = (): void => {
		timers = [];
	};
	return { clock, advance, crash };
}

/** Lets the Harness finish the work its timers and calls started. */
async function settle(): Promise<void> {
	for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
}

describe("the spike's sleeping task", () => {
	it("stays asleep until its time, then completes with the time as its outcome", async () => {
		const { clock, advance } = fakeClock(1_000_000);
		const spike: Spike = await openSpike(new MemoryStorage(), clock);
		const task = await spike.sleep(1_000_500);
		await advance(499);
		expect((await spike.status(task))?.outcome).toBeUndefined();
		await advance(1);
		expect(await spike.status(task)).toEqual({ state: "terminal", outcome: "completed", result: "time" });
		await spike.close();
	});
});

describe("the spike's asking task", () => {
	it("is woken by an answer, and refuses a second answer", async () => {
		const { clock, advance } = fakeClock(1_000_000);
		const spike = await openSpike(new MemoryStorage(), clock);
		const task = await spike.ask();
		expect(await spike.answer(task, "yes")).toBe("delivered");
		await advance(0);
		expect(await spike.status(task)).toEqual({ state: "terminal", outcome: "completed", result: "answer: yes" });
		expect(await spike.answer(task, "no")).toBe("closed");
		await spike.close();
	});

	it("refuses a second answer given before the task has run", async () => {
		const { clock } = fakeClock(1_000_000);
		const spike = await openSpike(new MemoryStorage(), clock);
		const task = await spike.ask();
		expect(await spike.answer(task, "first")).toBe("delivered");
		expect(await spike.answer(task, "second")).toBe("duplicate");
		await spike.close();
	});

	it("refuses an answer that does not match the schema", async () => {
		const { clock } = fakeClock(1_000_000);
		const spike = await openSpike(new MemoryStorage(), clock);
		const task = await spike.ask();
		expect(await spike.answer(task, 42 as unknown as string)).toBe("invalid");
		await spike.close();
	});

	it("gives up at its deadline when no answer came", async () => {
		const { clock, advance } = fakeClock(1_000_000);
		const spike = await openSpike(new MemoryStorage(), clock);
		const task = await spike.ask();
		await advance(4 * 60 * 60 * 1000);
		expect(await spike.status(task)).toEqual({ state: "terminal", outcome: "completed", result: "expired" });
		await spike.close();
	});
});

describe("the spike across a crash", () => {
	it("keeps a sleeping task and wakes it at its deadline after a restart", async () => {
		const storage = new MemoryStorage();
		const { clock, advance, crash } = fakeClock(1_000_000);
		const before = await openSpike(storage, clock);
		const task = await before.sleep(1_000_300);
		crash();
		const after = await openSpike(storage, clock);
		await advance(300);
		expect(await after.status(task)).toEqual({ state: "terminal", outcome: "completed", result: "time" });
		await after.close();
	});

	it("keeps an asking task, and delivers an answer given after the restart", async () => {
		const storage = new MemoryStorage();
		const { clock, crash } = fakeClock(1_000_000);
		const before = await openSpike(storage, clock);
		const task = await before.ask();
		crash();
		const after = await openSpike(storage, clock);
		expect(await after.answer(task, "after restart")).toBe("delivered");
		await after.close();
	});

	it("reports no state for a task that does not exist", async () => {
		const spike = await openSpike(new MemoryStorage(), fakeClock(0).clock);
		expect(await spike.status(999_999 as never)).toBeUndefined();
		await spike.close();
	});
});

describe("aborting a spike task", () => {
	it("marks a sleeping task, whose abort phase ends it as aborted", async () => {
		const { clock } = fakeClock(1_000_000);
		const spike = await openSpike(new MemoryStorage(), clock);
		const task = await spike.sleep(1_000_900);
		expect(await spike.abort(task)).toBe("marked");
		await settle();
		expect(await spike.status(task)).toEqual({ state: "terminal", outcome: "aborted" });
		await spike.close();
	});

	it("aborts an asking task the same way, and then refuses its answer", async () => {
		const { clock } = fakeClock(1_000_000);
		const spike = await openSpike(new MemoryStorage(), clock);
		const task = await spike.ask();
		expect(await spike.abort(task)).toBe("marked");
		await settle();
		expect(await spike.status(task)).toEqual({ state: "terminal", outcome: "aborted" });
		expect(await spike.answer(task, "late")).toBe("closed");
		await spike.close();
	});
});

describe("openSpikeFile", () => {
	it("creates the folder and the file for the task file with modes 0700 and 0600, and keeps the tasks", async () => {
		const { mkdtempSync, rmSync, statSync } = await import("node:fs");
		const { tmpdir } = await import("node:os");
		const { join } = await import("node:path");
		const { openSpikeFile } = await import("../../src/host/durable.ts");
		const folder = mkdtempSync(join(tmpdir(), "private-ai-spike-file-"));
		try {
			const path = join(folder, "spike", "tasks.db");
			const first = await openSpikeFile(path, fakeClock(1_000_000).clock);
			const task = await first.ask();
			await first.close();
			expect(statSync(join(folder, "spike")).mode & 0o777).toBe(0o700);
			expect(statSync(path).mode & 0o777).toBe(0o600);
			const second = await openSpikeFile(path, fakeClock(1_000_000).clock);
			expect(await second.answer(task, "after restart")).toBe("delivered");
			await second.close();
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
