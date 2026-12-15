import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startTicker } from "../../src/core/ticker.ts";

/** A tick that waits until the test releases it. */
function holdable() {
	let release: () => void = () => undefined;
	const done = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { done, release };
}

/** Lets the promises in flight finish. Microtasks only: fake timers also fake setImmediate. */
async function settle(): Promise<void> {
	for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe("the ticker", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("runs the tick on each interval", async () => {
		let ticks = 0;
		const ticker = startTicker({ everyMs: 1000, tick: async () => ticks++, onError: () => undefined });
		await vi.advanceTimersByTimeAsync(3000);
		expect(ticks).toBe(3);
		await ticker.stop();
	});

	it("runs one tick at a time: a tick still running is not started again", async () => {
		const gate = holdable();
		let started = 0;
		const ticker = startTicker({
			everyMs: 1000,
			tick: async () => {
				started++;
				await gate.done;
			},
			onError: () => undefined,
		});
		await vi.advanceTimersByTimeAsync(3000);
		expect(started).toBe(1);
		gate.release();
		await settle();
		await vi.advanceTimersByTimeAsync(1000);
		expect(started).toBe(2);
		await ticker.stop();
	});

	it("hands a failed tick to onError, and tries again on the next interval", async () => {
		const errors: unknown[] = [];
		let calls = 0;
		const ticker = startTicker({
			everyMs: 1000,
			tick: async () => {
				calls++;
				if (calls === 1) throw new Error("boom");
			},
			onError: (error) => errors.push(error),
		});
		await vi.advanceTimersByTimeAsync(1000);
		await settle();
		await vi.advanceTimersByTimeAsync(1000);
		await settle();
		expect(errors).toHaveLength(1);
		expect(calls).toBe(2);
		await ticker.stop();
	});

	it("runs nothing while paused, and resumes on the next interval", async () => {
		let ticks = 0;
		const ticker = startTicker({ everyMs: 1000, tick: async () => ticks++, onError: () => undefined });
		ticker.pause();
		await vi.advanceTimersByTimeAsync(2000);
		expect(ticks).toBe(0);
		ticker.resume();
		await vi.advanceTimersByTimeAsync(1000);
		expect(ticks).toBe(1);
		await ticker.stop();
	});

	it("stop clears the timer and waits for the tick in flight", async () => {
		const gate = holdable();
		let finished = false;
		const ticker = startTicker({
			everyMs: 1000,
			tick: async () => {
				await gate.done;
				finished = true;
			},
			onError: () => undefined,
		});
		await vi.advanceTimersByTimeAsync(1000);
		const stopping = ticker.stop();
		expect(finished).toBe(false);
		gate.release();
		await stopping;
		expect(finished).toBe(true);
	});
});
