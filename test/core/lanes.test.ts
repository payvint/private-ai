import { describe, expect, it } from "vitest";
import { Lanes } from "../../src/core/lanes.ts";
import type { Klass } from "../../src/core/classes.ts";

/** A job that waits until the test releases it, and records when it starts. */
function holdable(started: string[], name: string) {
	let release: () => void = () => undefined;
	const done = new Promise<void>((resolve) => {
		release = resolve;
	});
	const work = async (): Promise<string> => {
		started.push(name);
		await done;
		return name;
	};
	return { work, release };
}

async function settle(): Promise<void> {
	for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
}

describe("the two lanes", () => {
	it("runs one local step at a time, and the Claude lane up to its limit", async () => {
		const lanes = new Lanes({ local: 1, claude: 2 });
		let localRunning = 0;
		let localMax = 0;
		let claudeRunning = 0;
		let claudeMax = 0;
		const local = (): Promise<void> =>
			lanes.run("local", "answer", async () => {
				localRunning++;
				localMax = Math.max(localMax, localRunning);
				await settle();
				localRunning--;
			});
		const claude = (): Promise<void> =>
			lanes.run("claude", "answer", async () => {
				claudeRunning++;
				claudeMax = Math.max(claudeMax, claudeRunning);
				await settle();
				claudeRunning--;
			});
		await Promise.all([local(), local(), local(), claude(), claude(), claude()]);
		expect(localMax).toBe(1);
		expect(claudeMax).toBe(2);
	});

	it("starts classes in order, your answers first and coding last, oldest first within a class", async () => {
		const lanes = new Lanes({ local: 1, claude: 1 });
		const started: string[] = [];
		const first = holdable(started, "running");
		const running = lanes.run("local", "coding", first.work);
		await settle();
		const queued: [string, Klass][] = [
			["coding-1", "coding"],
			["answer-1", "answer"],
			["coding-2", "coding"],
			["scheduled-1", "scheduled"],
			["background-1", "background"],
			["answer-2", "answer"],
		];
		const waiting = queued.map(([name, klass]) => {
			const job = holdable(started, name);
			return { job, promise: lanes.run("local", klass, job.work) };
		});
		first.release();
		await running;
		for (const { job } of waiting) {
			job.release();
			await settle();
		}
		expect(started).toEqual(["running", "answer-1", "answer-2", "scheduled-1", "background-1", "coding-1", "coding-2"]);
	});

	it("holds the local lane for a session until it ends, and never interrupts it", async () => {
		const lanes = new Lanes({ local: 1, claude: 1 });
		const started: string[] = [];
		const session = holdable(started, "session");
		const sessionRun = lanes.run("local", "answer", session.work);
		await settle();
		const next = holdable(started, "next");
		const nextRun = lanes.run("local", "answer", next.work);
		await settle();
		expect(started).toEqual(["session"]);
		expect(lanes.status("local")).toEqual({ waiting: 1, running: 1 });
		session.release();
		expect(await sessionRun).toBe("session");
		await settle();
		expect(started).toEqual(["session", "next"]);
		next.release();
		expect(await nextRun).toBe("next");
	});

	it("serves only the nightly run while exclusive mode is on, and never stops a step that runs", async () => {
		const lanes = new Lanes({ local: 1, claude: 1 });
		const started: string[] = [];
		const running = holdable(started, "running");
		const runningRun = lanes.run("claude", "background", running.work);
		await settle();
		const waiting = holdable(started, "answer");
		const waitingRun = lanes.run("claude", "answer", waiting.work);
		lanes.setExclusive(true);
		await settle();
		expect(started).toEqual(["running"]);
		const nightly = holdable(started, "nightly");
		const nightlyRun = lanes.run("claude", "background", nightly.work, true);
		running.release();
		expect(await runningRun).toBe("running");
		await settle();
		expect(started).toEqual(["running", "nightly"]);
		nightly.release();
		await nightlyRun;
		expect(started).toEqual(["running", "nightly"]);
		lanes.setExclusive(false);
		await settle();
		expect(started).toEqual(["running", "nightly", "answer"]);
		waiting.release();
		await waitingRun;
	});

	it("frees a slot when its work fails, and reports the failure to its caller", async () => {
		const lanes = new Lanes({ local: 1, claude: 1 });
		await expect(lanes.run("local", "answer", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
		expect(await lanes.run("local", "answer", async () => "next")).toBe("next");
		expect(lanes.status("local")).toEqual({ waiting: 0, running: 0 });
	});

	it("frees a slot when its work throws before its first await", async () => {
		const lanes = new Lanes({ local: 1, claude: 1 });
		await expect(
			lanes.run("local", "answer", () => {
				throw new Error("sync boom");
			}),
		).rejects.toThrow("sync boom");
		expect(await lanes.run("local", "answer", async () => "ok")).toBe("ok");
	});
});

describe("what the lanes report about each job", () => {
	it("a queued step reports its task and when it was queued, until it starts", async () => {
		let clock = 1000;
		const lanes = new Lanes({ local: 1, claude: 1 }, () => clock);
		const started: string[] = [];
		const first = holdable(started, "first");
		const second = holdable(started, "second");
		const running = lanes.run("local", "answer", first.work);
		const waiting = lanes.run("local", "answer", second.work, false, "7");
		await settle();
		expect(lanes.queuedSince("7")).toBe(1000);
		expect(lanes.queuedSince("8")).toBeUndefined();
		clock = 5000;
		first.release();
		await running;
		await settle();
		expect(lanes.queuedSince("7")).toBeUndefined();
		second.release();
		await waiting;
	});

	it("calls the start hook for an owned step when it starts, before its work, and not for one with no owner", async () => {
		const order: string[] = [];
		const lanes = new Lanes({ local: 1, claude: 1 }, () => 0, (owner) => order.push(`hook ${owner}`));
		await lanes.run("local", "answer", async () => {
			order.push("work");
		}, false, "7");
		await lanes.run("local", "answer", async () => {
			order.push("unowned");
		});
		expect(order).toEqual(["hook 7", "work", "unowned"]);
	});

	it("reports exclusive mode", () => {
		const lanes = new Lanes({ local: 1, claude: 1 });
		expect(lanes.isExclusive()).toBe(false);
		lanes.setExclusive(true);
		expect(lanes.isExclusive()).toBe(true);
	});
});

