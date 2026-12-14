import { MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { type RuntimeClock, openRuntime } from "../../src/core/runtime/durable.ts";
import type { Kind, QuestionLog, Runtime, TaskRef } from "../../src/core/runtime/types.ts";

/** A clock the test moves by hand. `crash` drops every timer, as a process that died would. */
function fakeClock(start: number) {
	let now = start;
	let timers: Array<{ at: number; run: () => void; cancelled: boolean }> = [];
	const clock: RuntimeClock = {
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
	return { clock, advance, crash, now: () => now };
}

async function settle(): Promise<void> {
	for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** The questions log in memory, with the same rules as the store's: one open question per task and step. */
function memoryQuestions() {
	const rows: { id: number; task: TaskRef; step: string; question: string; answer?: string }[] = [];
	const log: QuestionLog = {
		asked(task, step, question) {
			const open = rows.find((row) => row.task === task && row.step === step && row.answer === undefined);
			if (open !== undefined) return open.id;
			const id = rows.length + 1;
			rows.push({ id, task, step, question });
			return id;
		},
		answered(task, id, text) {
			const row = rows.find((item) => item.id === id && item.task === task && item.answer === undefined);
			if (row === undefined) return false;
			row.answer = text;
			return true;
		},
	};
	return { log, rows };
}

const sleeper = (results: string[]): Kind => ({
	name: "test.sleeper",
	version: 1,
	first: "wait",
	phases: {
		wait: async ({ input }) => ({ move: "sleep", until: (input as { until: number }).until, to: "done" }),
		done: async () => {
			results.push("time");
			return { move: "finish", result: "time" };
		},
	},
});

const asker = (version: number, results: string[]): Kind => ({
	name: "test.asker",
	version,
	first: "ask",
	phases: {
		ask: async ({ input }) => ({
			move: "ask",
			question: "Which?",
			deadline: (input as { deadline: number }).deadline,
			to: "after",
		}),
		after: async ({ answer }) => {
			const result = answer === undefined ? "expired" : `v${version}: ${answer}`;
			results.push(result);
			return { move: "finish", result };
		},
	},
});

describe("the task runtime", () => {
	it("keeps a sleeping task and a waiting task through a restart, and wakes each on its own time", async () => {
		const { clock, advance, crash, now } = fakeClock(1_000_000);
		const storage = new MemoryStorage();
		const questions = memoryQuestions();
		const results: string[] = [];
		const kinds = [sleeper(results), asker(1, results)];
		const first = await openRuntime(storage, { kinds, questions: questions.log, clock });
		const sleep = await first.start(sleeper(results), { until: now() + 500 });
		await settle();
		const wait = await first.start(asker(1, results), { deadline: now() + 5_000 });
		await settle();
		crash();
		const second = await openRuntime(storage, { kinds, questions: questions.log, clock });
		await advance(600);
		expect(results).toEqual(["time"]);
		const live = await second.live();
		expect(live.map((task) => task.id)).toEqual([wait]);
		expect(live[0]?.kind).toBe("test.asker@1");
		expect(live.some((task) => task.id === sleep)).toBe(false);
	});

	it("wakes the waiting task on the answer, and the other one on its deadline", async () => {
		const { clock, advance, now } = fakeClock(1_000_000);
		const storage = new MemoryStorage();
		const questions = memoryQuestions();
		const results: string[] = [];
		const runtime = await openRuntime(storage, { kinds: [asker(1, results)], questions: questions.log, clock });
		const answered = await runtime.start(asker(1, results), { deadline: now() + 5_000 });
		await settle();
		const expired = await runtime.start(asker(1, results), { deadline: now() + 1_000 });
		await settle();
		expect(questions.rows.map((row) => row.task)).toEqual([answered, expired]);
		expect(await runtime.answer(answered, questions.rows[0]?.id ?? 0, "yes")).toBe("delivered");
		await advance(1_500);
		expect(results).toEqual(["v1: yes", "expired"]);
	});

	it("refuses a second answer, even with different text", async () => {
		const { clock, advance, now } = fakeClock(1_000_000);
		const questions = memoryQuestions();
		const results: string[] = [];
		const runtime = await openRuntime(new MemoryStorage(), { kinds: [asker(1, results)], questions: questions.log, clock });
		const task = await runtime.start(asker(1, results), { deadline: now() + 5_000 });
		await settle();
		const question = questions.rows[0]?.id ?? 0;
		expect(await runtime.answer(task, question, "yes")).toBe("delivered");
		expect(await runtime.answer(task, question, "no")).toBe("refused");
		await advance(0);
		expect(results).toEqual(["v1: yes"]);
		expect(questions.rows[0]?.answer).toBe("yes");
	});

	it("refuses an answer to a question of another task", async () => {
		const { clock, now } = fakeClock(1_000_000);
		const questions = memoryQuestions();
		const results: string[] = [];
		const runtime = await openRuntime(new MemoryStorage(), { kinds: [asker(1, results)], questions: questions.log, clock });
		const first = await runtime.start(asker(1, results), { deadline: now() + 5_000 });
		await settle();
		const second = await runtime.start(asker(1, results), { deadline: now() + 5_000 });
		await settle();
		const otherQuestion = questions.rows.find((row) => row.task === second)?.id ?? 0;
		expect(await runtime.answer(first, otherQuestion, "yes")).toBe("refused");
	});

	it("stops the child tasks when their parent stops", async () => {
		const { clock, advance, now } = fakeClock(1_000_000);
		const results: string[] = [];
		const runtime = await openRuntime(new MemoryStorage(), { kinds: [sleeper(results)], questions: memoryQuestions().log, clock });
		const parent = await runtime.start(sleeper(results), { until: now() + 9_000_000 });
		await runtime.start(sleeper(results), { until: now() + 9_000_000 }, parent);
		expect(await runtime.stop(parent)).toBe("marked");
		await advance(0);
		expect(await runtime.live()).toEqual([]);
		expect(results).toEqual([]);
	});

	it("keeps a waiting task on its own version after a new one is installed", async () => {
		const { clock, now } = fakeClock(1_000_000);
		const storage = new MemoryStorage();
		const questions = memoryQuestions();
		const results: string[] = [];
		const old = await openRuntime(storage, { kinds: [asker(1, results)], questions: questions.log, clock });
		const waiting = await old.start(asker(1, results), { deadline: now() + 5_000 });
		await settle();
		const release = await openRuntime(storage, { kinds: [asker(1, results), asker(2, results)], questions: questions.log, clock });
		expect(await release.answer(waiting, questions.rows[0]?.id ?? 0, "yes")).toBe("delivered");
		await settle();
		expect(results).toEqual(["v1: yes"]);
		const fresh = await release.start(asker(2, results), { deadline: now() + 5_000 });
		await settle();
		expect(await release.answer(fresh, questions.rows[1]?.id ?? 0, "yes")).toBe("delivered");
		await settle();
		expect(results).toEqual(["v1: yes", "v2: yes"]);
	});

	it("reports a waiting task whose version is no longer installed as blocked, not healthy", async () => {
		const { clock, now } = fakeClock(1_000_000);
		const storage = new MemoryStorage();
		const questions = memoryQuestions();
		const results: string[] = [];
		const old = await openRuntime(storage, { kinds: [asker(1, results)], questions: questions.log, clock });
		await old.start(asker(1, results), { deadline: now() + 5_000 });
		await settle();
		const dropped = await openRuntime(storage, { kinds: [asker(2, results)], questions: questions.log, clock });
		const live = await dropped.live();
		expect(live).toHaveLength(1);
		expect(live[0]?.blocked).toBe("version_not_installed");
		expect(live[0]?.status).toBe("sleeping");
	});

	it("refuses to start a kind that is not installed, and reports an unknown task as unknown", async () => {
		const { clock } = fakeClock(1_000_000);
		const results: string[] = [];
		const runtime: Runtime = await openRuntime(new MemoryStorage(), { kinds: [asker(1, results)], questions: memoryQuestions().log, clock });
		await expect(runtime.start(asker(9, results), { deadline: 1 })).rejects.toThrow("kind test.asker@9 is not installed");
		expect(await runtime.stop(4242)).toBe("unknown");
		expect(await runtime.answer(4242, 1, "x")).toBe("refused");
	});

	it("refuses a kind whose first phase or reserved phase name is wrong", async () => {
		const { clock } = fakeClock(1_000_000);
		const results: string[] = [];
		const noFirst: Kind = { name: "test.bad", version: 1, first: "missing", phases: { other: async () => ({ move: "finish", result: "x" }) } };
		const reserved: Kind = { name: "test.bad", version: 2, first: "resume", phases: { resume: async () => ({ move: "finish", result: "x" }) } };
		await expect(openRuntime(new MemoryStorage(), { kinds: [noFirst], questions: memoryQuestions().log, clock })).rejects.toThrow("has no phase missing");
		await expect(openRuntime(new MemoryStorage(), { kinds: [reserved], questions: memoryQuestions().log, clock })).rejects.toThrow("is reserved");
		expect(results).toEqual([]);
	});

	it("runs each kind of move: a plain next, and a finish", async () => {
		const { clock, advance } = fakeClock(1_000_000);
		const results: string[] = [];
		const chain: Kind = {
			name: "test.chain",
			version: 1,
			first: "one",
			phases: {
				one: async () => ({ move: "next", to: "two" }),
				two: async () => {
					results.push("two");
					return { move: "finish", result: "done" };
				},
			},
		};
		const runtime = await openRuntime(new MemoryStorage(), { kinds: [chain], questions: memoryQuestions().log, clock });
		await runtime.start(chain, {});
		await advance(0);
		expect(results).toEqual(["two"]);
	});
});
