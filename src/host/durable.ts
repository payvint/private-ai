/**
 * The spike's two pi-durable tasks, behind a small interface (architecture, section 3). This is the only file that
 * imports pi-durable and the packages it is built on. A task sleeps until a time, or until an answer arrives, and
 * the answer is refused when it comes twice.
 */
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
	createRegistry,
	defineExtension,
	defineSignal,
	defineTask,
	Harness,
	type MemoryStorage,
	type SignalResult,
	type TaskId,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { dirname } from "node:path";
import { privateFile, privateFolder } from "../store/files.ts";
import { CONFIG } from "../config.ts";

/** A number read from outside (a URL, a file) as a task's ID. The ID is only checked by pi-durable, which refuses unknown ones. */
export function asTaskId(value: number): TaskId {
	return value as TaskId;
}

export type Storage = MemoryStorage | Awaited<ReturnType<typeof openNodeSqliteStorage>>;

/** The clock and timers of the Harness. Tests pass a fake one; the spike host passes none. */
export interface Clock {
	now?: () => number;
	setTimer?: Parameters<typeof Harness.open>[1]["setTimer"];
}

/** How long an asking task waits before it gives up, when it is not answered. */
const ASK_DEADLINE_MS = CONFIG.spike.askDeadlineSeconds * 1000;

const Sleep = defineTask<{ until: number }, { phase: "wait" } | { phase: "woke" }, string>({
	name: "spike.sleep",
	version: 1,
	initial: () => ({ phase: "wait" }),
	phases: {
		wait: (task, runtime, context) => runtime.sleepUntil(task.input.until, { phase: "woke" }, context),
		woke: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: "time" } }), context),
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

export const Answer = defineSignal({ name: "spike.answer", version: 1, schema: obj({ text: str() }) });

const Ask = defineTask<{ deadline: number }, { phase: "ask" } | { phase: "answered" }, string>({
	name: "spike.ask",
	version: 1,
	initial: () => ({ phase: "ask" }),
	phases: {
		ask: (task, runtime, context) =>
			runtime.commit(
				() => ({
					status: "sleeping",
					signals: [Answer.key("answer")],
					until: task.input.deadline,
					checkpoint: { phase: "answered" },
				}),
				context,
			),
		answered: async (_task, runtime, context) => {
			const state = await runtime.readSignal(Answer, "answer", context);
			const result = state?.kind === "value" ? `answer: ${state.value.text}` : "expired";
			await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result } }), context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tasks: [Sleep, Ask] }));

/** A task as the spike reports it: its state, and for a finished task, how it ended. */
export interface TaskSummary {
	state: string;
	outcome?: string;
	/** What a completed task returned: for the asking task, the answer it was given. */
	result?: unknown;
}

export interface Spike {
	sleep(until: number): Promise<TaskId>;
	ask(): Promise<TaskId>;
	answer(task: TaskId, text: string): Promise<SignalResult>;
	/** The task's summary, or undefined when there is no such task. */
	status(task: TaskId): Promise<TaskSummary | undefined>;
	/** Marks a task for abort: it stops, and its abort phase cleans up. */
	abort(task: TaskId): Promise<"marked" | "terminal">;
	close(): Promise<void>;
}

/** Opens the spike over a storage. Every call passes the same context: the spike has no user to speak for. */
export async function openSpike(storage: Storage, clock: Clock = {}): Promise<Spike> {
	const context: Context = BACKGROUND_CONTEXT;
	const harness = await Harness.open(
		storage,
		{ models: createModels(), registry, now: clock.now, setTimer: clock.setTimer },
		context,
	);
	// Resumes the work a lost process left, and the sleeps that are due: without it, scheduling does not run.
	harness.resume();
	const root = await harness.root(context, {});
	const ownership = { ownership: { kind: "conversation" } } as const;
	const now = clock.now ?? Date.now;
	return {
		sleep: async (until) => root.commit((tx) => tx.createTask(Sleep, { until }, ownership), context),
		ask: () => root.commit((tx) => tx.createTask(Ask, { deadline: now() + ASK_DEADLINE_MS }, ownership), context),
		answer: (task, text) => harness.signal(task, Answer, "answer", { text }, context),
		status: async (task) => {
			const record = await harness.getTask(task, context);
			if (record === undefined) return undefined;
			const { state } = record;
			if (state.status !== "terminal") return { state: state.status };
			const result = state.outcome.status === "completed" ? state.outcome.result : undefined;
			return { state: state.status, outcome: state.outcome.status, result };
		},
		abort: (task) => harness.abortTask(task, context),
		close: () => harness.close(context),
	};
}

/** Opens the spike's SQLite file, created first with mode 0600 in a folder only you can read (section 3). */
export async function openSpikeFile(path: string, clock: Clock = {}): Promise<Spike> {
	privateFolder(dirname(path));
	privateFile(path);
	return openSpike(await openNodeSqliteStorage(path), clock);
}
