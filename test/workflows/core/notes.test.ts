import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { Lanes } from "../../../src/core/lanes.ts";
import type { LiveTask } from "../../../src/core/runtime/types.ts";
import { questionLog } from "../../../src/store/questions.ts";
import { recordMessage } from "../../../src/store/origins.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { type NotesHost, noteOutside, startNotes, stepStarted, sweepNotes } from "../../../src/workflows/core/notes.ts";
import { fakeLog, testDatabase } from "../../channels/telegram/fakes.ts";
import { fakeChat, fakeClock, type Sent } from "../fakes.ts";

const START = Date.UTC(2026, 11, 15, 8);
const MIN = 60_000;
const CHAT = 1;
const MESSAGE = 10;

/** A world the sweep reads: tasks that are live, a lane queue, the flags, and a chat. */
function world() {
	const scratch = testDatabase();
	const db: DatabaseSync = scratch.db;
	const clock = fakeClock(START);
	const chat = fakeChat();
	const log = fakeLog();
	const live = new Map<string, LiveTask>();
	const queue = new Map<string, number>();
	const flags = { exclusive: false, night: false };
	const host = (ports: NotesHost["ports"] = { notify: chat.notify }): NotesHost => ({
		db,
		log,
		now: () => new Date(clock.now()),
		ports,
		runtime: { live: async () => [...live.values()] },
		queuedSince: (task) => queue.get(task),
		exclusive: () => flags.exclusive,
		night: () => flags.night,
		// The tests were written for a blocked threshold of a minute; the production value is shorter.
		config: { ...CONFIG.notes, blockedAfterSeconds: 60 },
	});
	/** Starts a task of a message, as the intake does, at the clock's time. */
	const start = (id: string, status: LiveTask["status"] = "running") => {
		createTask(db, { id, plan: {}, at: new Date(clock.now()).toISOString() });
		recordMessage(db, { chatId: CHAT, messageId: MESSAGE, task: id, role: "origin", at: new Date(clock.now()).toISOString() });
		live.set(id, { id: Number(id), kind: "weight@1", step: "store", status });
	};
	return { scratch, db, clock, chat, log, live, queue, flags, host, start };
}

/** The texts a sweep sent, in order. */
function texts(sent: Sent[]): string[] {
	return sent.map((item) => item.text);
}

describe("the notes while a task works", () => {
	let w: ReturnType<typeof world>;

	beforeEach(() => {
		w = world();
	});
	afterEach(() => w.scratch.remove());

	it("a working note at ten minutes, then one every ten minutes, and none in between", async () => {
		w.start("1");
		await w.clock.advance(9 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
		await w.clock.advance(MIN);
		expect(await sweepNotes(w.host())).toBe(1);
		expect(w.chat.sent[0]).toMatchObject({ chatId: CHAT, text: "Still working (10 min).", replyTo: MESSAGE });
		await w.clock.advance(5 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
		await w.clock.advance(5 * MIN);
		expect(await sweepNotes(w.host())).toBe(1);
		expect(texts(w.chat.sent)).toEqual(["Still working (10 min).", "Still working (20 min)."]);
		expect(await sweepNotes(w.host())).toBe(0);
	});

	it("a working note of a fixed plan names its step and the step's label", async () => {
		w.start("1");
		await w.clock.advance(10 * MIN);
		const stepOf = () => ({ n: 1, total: 2, label: "storing your weight" });
		expect(await sweepNotes({ ...w.host(), stepOf })).toBe(1);
		expect(texts(w.chat.sent)).toEqual(["Still working (10 min): step 1 of 2, storing your weight."]);
	});

	it("a task that was away gets one catch-up note at once, not a burst", async () => {
		w.start("1");
		await w.clock.advance(45 * MIN);
		expect(await sweepNotes(w.host())).toBe(1);
		expect(await sweepNotes(w.host())).toBe(0);
		await w.clock.advance(10 * MIN);
		expect(await sweepNotes(w.host())).toBe(1);
		expect(texts(w.chat.sent)).toEqual(["Still working (45 min).", "Still working (55 min)."]);
	});

	it("a task blocked in a lane gets one blocked note, no working note while it waits, and one resumed note when it goes on", async () => {
		w.start("1");
		await w.clock.advance(3 * MIN);
		w.queue.set("1", w.clock.now());
		await w.clock.advance(30_000);
		expect(await sweepNotes(w.host())).toBe(0);
		await w.clock.advance(31_000);
		expect(await sweepNotes(w.host())).toBe(1);
		await w.clock.advance(10 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
		w.queue.delete("1");
		expect(await sweepNotes(w.host())).toBe(1);
		expect(await sweepNotes(w.host())).toBe(0);
		expect(texts(w.chat.sent)).toEqual([
			"Blocked by another task. I'll get back to you when it ends.",
			"Working on your task now.",
		]);
	});

	it("a wait for the nightly run's lanes says so", async () => {
		w.start("1");
		w.flags.exclusive = true;
		w.queue.set("1", START);
		await w.clock.advance(2 * MIN);
		expect(await sweepNotes(w.host())).toBe(1);
		expect(w.chat.sent[0]?.text).toBe("Blocked by the nightly run. I'll get back to you when it ends.");
	});

	it("while the night flag is on, no working notes go out; after it, the due one goes out at once", async () => {
		w.start("1");
		w.flags.night = true;
		await w.clock.advance(35 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
		w.flags.night = false;
		expect(await sweepNotes(w.host())).toBe(1);
		expect(w.chat.sent[0]?.text).toBe("Still working (35 min).");
	});

	it("a task waiting for an answer gets no note, and its clock starts at the answer", async () => {
		w.start("1", "sleeping");
		await w.clock.advance(20 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
		const question = questionLog(w.db).asked(1, "after", "Which one?", new Date(w.clock.now()).toISOString(), ["first", "second"]);
		w.live.set("1", { id: 1, kind: "weight@1", step: "after", status: "running" });
		expect(await sweepNotes(w.host())).toBe(0);
		await w.clock.advance(10 * MIN);
		questionLog(w.db).answered(1, question, "first", new Date(w.clock.now()).toISOString());
		await w.clock.advance(9 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
		await w.clock.advance(MIN);
		expect(await sweepNotes(w.host())).toBe(1);
		expect(w.chat.sent[0]?.text).toBe("Still working (40 min).");
	});

	it("a task the runtime reports as blocked gets no note", async () => {
		w.start("1");
		w.live.set("1", { id: 1, kind: "weight@1", step: "store", status: "running", blocked: "version_not_installed" });
		await w.clock.advance(30 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
	});

	it("a task with no message, such as a scheduled job, gets no note", async () => {
		createTask(w.db, { id: "2", plan: {}, at: new Date(w.clock.now()).toISOString() });
		w.live.set("2", { id: 2, kind: "job@1", step: "run", status: "running" });
		await w.clock.advance(30 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
	});

	it("a task that has replied, or has finished, gets no note", async () => {
		w.start("1");
		recordMessage(w.db, { chatId: CHAT, messageId: 99, task: "1", role: "reply", at: new Date(w.clock.now()).toISOString() });
		w.start("2");
		w.live.set("2", { id: 2, kind: "weight@1", step: "store", status: "terminal" });
		await w.clock.advance(30 * MIN);
		expect(await sweepNotes(w.host())).toBe(0);
	});

	it("without a connected channel nothing is sent or recorded", async () => {
		w.start("1");
		await w.clock.advance(20 * MIN);
		expect(await sweepNotes(w.host({}))).toBe(0);
		expect(w.db.prepare("SELECT count(*) AS n FROM notes").get()?.n).toBe(0);
	});

	it("a failed send is released and logged, and the next sweep sends it", async () => {
		w.start("1");
		let fail = true;
		const flaky = async (chatId: number, text: string, replyTo: number) => {
			if (fail) {
				fail = false;
				throw new Error("the network is down");
			}
			return w.chat.notify(chatId, text, replyTo);
		};
		await w.clock.advance(10 * MIN);
		expect(await sweepNotes(w.host({ notify: flaky }))).toBe(0);
		expect(w.db.prepare("SELECT count(*) AS n FROM notes").get()?.n).toBe(0);
		expect(w.log.events).toEqual([expect.objectContaining({ level: "warn", component: "notes", task: "1", code: "telegram.failed" })]);
		expect(await sweepNotes(w.host({ notify: flaky }))).toBe(1);
		expect(w.chat.sent).toHaveLength(1);
	});
});

describe("the notes' timer", () => {
	let w: ReturnType<typeof world>;

	beforeEach(() => {
		w = world();
	});
	afterEach(() => {
		w.scratch.remove();
		vi.useRealTimers();
	});

	it("sweeps on its interval, and stops cleanly", async () => {
		w.start("1");
		await w.clock.advance(10 * MIN);
		vi.useFakeTimers();
		const ticker = startNotes(w.host(), 1000);
		await vi.advanceTimersByTimeAsync(1000);
		expect(w.chat.sent).toHaveLength(1);
		await ticker.stop();
		await vi.advanceTimersByTimeAsync(5000);
		expect(w.chat.sent).toHaveLength(1);
	});
});

describe("the resumed note, sent when the lane starts the step", () => {
	let w: ReturnType<typeof world>;

	beforeEach(() => {
		w = world();
	});
	afterEach(() => w.scratch.remove());

	it("goes out before the blocked step's work runs, so it comes before the reply", async () => {
		w.start("1");
		const host: NotesHost = {
			...w.host(),
			queuedSince: (task) => lanes.queuedSince(task),
			exclusive: () => lanes.isExclusive(),
		};
		const lanes = new Lanes({ local: 1, claude: 1 }, () => w.clock.now(), (task) => stepStarted(host, task));
		let release: () => void = () => undefined;
		const held = lanes.run("local", "answer", () => new Promise<void>((resolve) => { release = resolve; }));
		let seenWhenStarted: string[] = [];
		const queued = lanes.run(
			"local",
			"answer",
			async () => {
				seenWhenStarted = texts(w.chat.sent);
			},
			false,
			"1",
		);
		await w.clock.advance(61_000);
		expect(await sweepNotes(host)).toBe(1);
		release();
		await held;
		await queued;
		expect(seenWhenStarted).toEqual(["Blocked by another task. I'll get back to you when it ends.", "Working on your task now."]);
		expect(await sweepNotes(host)).toBe(0);
	});

	it("a step that starts with no blocked note before it sends nothing, and a host with no channel sends nothing", () => {
		w.start("1");
		stepStarted(w.host(), "1");
		stepStarted(w.host({}), "1");
		expect(w.chat.sent).toHaveLength(0);
	});
});

describe("a note for a wait outside", () => {
	let w: ReturnType<typeof world>;

	beforeEach(() => {
		w = world();
	});
	afterEach(() => w.scratch.remove());

	it("goes out once, as a reply to the task's message", async () => {
		w.start("1", "sleeping");
		const text = "Your workout isn't in Garmin Connect yet. I'll check every 2 minutes for 30 minutes.";
		expect(await noteOutside(w.host(), "1", text)).toBe(true);
		expect(await noteOutside(w.host(), "1", text)).toBe(false);
		expect(w.chat.sent).toEqual([expect.objectContaining({ text, replyTo: MESSAGE })]);
	});

	it("is not sent without a connected channel, and is not recorded", async () => {
		w.start("1", "sleeping");
		expect(await noteOutside(w.host({}), "1", "waiting")).toBe(false);
		expect(w.db.prepare("SELECT count(*) AS n FROM notes").get()?.n).toBe(0);
	});

	it("is not sent for a task with no message", async () => {
		createTask(w.db, { id: "3", plan: {}, at: new Date(w.clock.now()).toISOString() });
		expect(await noteOutside(w.host(), "3", "waiting")).toBe(false);
	});
});
