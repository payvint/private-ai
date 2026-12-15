/**
 * The adapter from our runtime (types.ts) to pi-durable (ADR 17). It is the only file of the service's own code that
 * imports pi-durable (the spike's host.ts aside, until ticket 10 removes the spike). A task kind's phases become
 * pi-durable phases; an ask records its question, then sleeps until the answer or the deadline, whichever comes first.
 * Each version of a kind is its own pi-durable definition, so a task waiting across a release keeps the version it
 * started with, as long as that version is still installed.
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
	type RunningTask,
	type TaskId,
	type TaskRuntime,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { dirname } from "node:path";
import { privateFile, privateFolder } from "../../store/files.ts";
import type { AnswerResult, Kind, LiveTask, Move, Phase, QuestionLog, Runtime, TaskRef } from "./types.ts";

export type Storage = MemoryStorage | Awaited<ReturnType<typeof openNodeSqliteStorage>>;

/** The clock and timers of the Harness. Tests pass a fake one; production passes none. */
export interface RuntimeClock {
	now?: () => number;
	setTimer?: Parameters<typeof Harness.open>[1]["setTimer"];
}

export interface RuntimeOptions {
	kinds: readonly Kind[];
	questions: QuestionLog;
	clock?: RuntimeClock;
}

/** Why a task is blocked when its kind's version is no longer installed. */
const VERSION_GONE = "version_not_installed";

/** The phase a task waits in when it asked a question; `to` is the phase that runs after the answer or the deadline. */
const RESUME = "resume";

/** Where a task stands, kept in the task file only (what each task did goes to the store). */
interface Checkpoint {
	phase: string;
	to?: string;
	question?: number;
}

const Answer = defineSignal({ name: "private-ai.answer", version: 1, schema: obj({ text: str() }) });

type Handler = (
	task: RunningTask<unknown, Checkpoint, string>,
	runtime: TaskRuntime<unknown, Checkpoint, string, object>,
	context: Context,
) => Promise<void>;

/** The pi-durable definition of one version of a kind. */
function definitionFor(kind: Kind, questions: QuestionLog, now: () => number) {
	if (kind.phases[RESUME] !== undefined) throw new Error(`the phase name ${RESUME} is reserved`);
	if (kind.phases[kind.first] === undefined) throw new Error(`kind ${kind.name}@${kind.version} has no phase ${kind.first}`);
	const at = (): string => new Date(now()).toISOString();

	const apply = async (
		move: Move,
		step: string,
		task: RunningTask<unknown, Checkpoint, string>,
		runtime: TaskRuntime<unknown, Checkpoint, string, object>,
		context: Context,
	): Promise<void> => {
		switch (move.move) {
			case "next":
				await runtime.commit(() => ({ status: "running", checkpoint: { phase: move.to } }), context);
				return;
			case "sleep":
				await runtime.sleepUntil(move.until, { phase: move.to }, context);
				return;
			case "ask": {
				const question = questions.asked(Number(task.id), step, move.question, at(), move.choices);
				await runtime.commit(
					() => ({
						status: "sleeping",
						signals: [Answer.key(`q${question}`)],
						until: move.deadline,
						checkpoint: { phase: RESUME, to: move.to, question },
					}),
					context,
				);
				return;
			}
			case "finish":
				await runtime.commit(
					() => ({ status: "terminal", outcome: { status: "completed", result: move.result } }),
					context,
				);
				return;
		}
	};

	const runPhase = async (
		name: string,
		phase: Phase,
		task: RunningTask<unknown, Checkpoint, string>,
		runtime: TaskRuntime<unknown, Checkpoint, string, object>,
		context: Context,
		answer?: string,
	): Promise<void> => {
		const move = await phase({ task: Number(task.id), input: task.input, answer });
		await apply(move, name, task, runtime, context);
	};

	const phases: Record<string, Handler> = {};
	for (const [name, phase] of Object.entries(kind.phases)) {
		phases[name] = (task, runtime, context) => runPhase(name, phase, task, runtime, context);
	}
	phases[RESUME] = async (task, runtime, context) => {
		const { to, question } = task.state.checkpoint;
		const phase = to === undefined ? undefined : kind.phases[to];
		if (phase === undefined || question === undefined || to === undefined) {
			throw new Error(`task ${task.id} waits for an answer with no phase to resume`);
		}
		const state = await runtime.readSignal(Answer, `q${question}`, context);
		const answer = state?.kind === "value" ? state.value.text : undefined;
		await runPhase(to, phase, task, runtime, context, answer);
	};

	return defineTask<unknown, Checkpoint, string>({
		name: `${kind.name}@${kind.version}`,
		version: kind.version,
		initial: () => ({ phase: kind.first }),
		phases,
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});
}

/** The phase in a task's checkpoint, or "" when the state has none. */
function phaseOf(checkpoint: unknown): string {
	const phase = typeof checkpoint === "object" && checkpoint !== null ? (checkpoint as { phase?: unknown }).phase : undefined;
	return typeof phase === "string" ? phase : "";
}

/** Opens the runtime over a storage. Every call passes the same context: the service has no user to speak for. */
export async function openRuntime(storage: Storage, options: RuntimeOptions): Promise<Runtime> {
	const now = options.clock?.now ?? Date.now;
	const registry = createRegistry();
	const definitions = new Map<string, ReturnType<typeof definitionFor>>();
	for (const kind of options.kinds) {
		const definition = definitionFor(kind, options.questions, now);
		definitions.set(`${kind.name}@${kind.version}`, definition);
	}
	registry.install(defineExtension({ name: "private-ai", tasks: [...definitions.values()] }));
	const context: Context = BACKGROUND_CONTEXT;
	const harness = await Harness.open(
		storage,
		{ models: createModels(), registry, now: options.clock?.now, setTimer: options.clock?.setTimer },
		context,
	);
	// Resumes the work a lost process left, and the sleeps that are due: without it, scheduling does not run.
	harness.resume();
	const root = await harness.root(context, {});
	return {
		async start(kind, input, parent) {
			const definition = definitions.get(`${kind.name}@${kind.version}`);
			if (definition === undefined) throw new Error(`kind ${kind.name}@${kind.version} is not installed`);
			const ownership =
				parent === undefined ? ({ kind: "conversation" } as const) : ({ kind: "task", taskId: parent as TaskId } as const);
			const id = await root.commit((tx) => tx.createTask(definition, input, { ownership }), context);
			return Number(id);
		},
		async stop(task) {
			const taskId = task as TaskId;
			if ((await harness.getTask(taskId, context)) === undefined) return "unknown";
			const result = await harness.abortTask(taskId, context);
			return result === "marked" ? "marked" : "finished";
		},
		async answer(task, question, text): Promise<AnswerResult> {
			const result = await harness.signal(task as TaskId, Answer, `q${question}`, { text }, context);
			if (result !== "delivered") return "refused";
			return options.questions.answered(task, question, text, new Date(now()).toISOString()) ? "delivered" : "refused";
		},
		async live() {
			const inspected = await harness.inspect(context);
			return inspected.tasks.map((entry): LiveTask => {
				// A task whose version is no longer installed is not run, and pi-durable does not say so: each version has its
				// own name, so the stored name is the only clue. Report it, so a deploy cannot leave waiting tasks looking healthy.
				const blocked = entry.state.kind === "blocked" ? String(entry.state.reason) : definitions.has(entry.record.kind) ? undefined : VERSION_GONE;
				return {
					id: Number(entry.record.id) as TaskRef,
					kind: entry.record.kind,
					step: phaseOf(entry.record.state.checkpoint),
					status: entry.record.state.status,
					...(blocked === undefined ? {} : { blocked }),
				};
			});
		},
		close: () => harness.close(context),
	};
}

/** Opens the runtime over its SQLite file, created first with mode 0600 in a folder only you can read (section 3). */
export async function openRuntimeFile(path: string, options: RuntimeOptions): Promise<Runtime> {
	privateFolder(dirname(path));
	privateFile(path);
	return openRuntime(await openNodeSqliteStorage(path), options);
}
