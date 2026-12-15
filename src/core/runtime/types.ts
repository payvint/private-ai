/**
 * Our task runtime (architecture, section 3; ADR 17). Workflows see only this file: they define task kinds made of phases,
 * and ask the runtime to start, stop, answer and list tasks. The adapter (durable.ts) is the only code behind it that
 * knows pi-durable.
 */

/** A task's number, as the runtime reports it. It is the key of the task file, so it stays the same after a restart. */
export type TaskRef = number;

/** What a phase does next. A phase never changes the task's state itself: it returns one of these. */
export type Move =
	| { move: "next"; to: string }
	| { move: "sleep"; until: number; to: string }
	| { move: "ask"; question: string; deadline: number; to: string; choices?: readonly string[] }
	| { move: "finish"; result: string };

/** The input the task started with, and the answer when the phase runs after a question. `answer` is undefined when the
 * deadline came first. */
export interface PhaseContext {
	/** The task this phase runs for, so a phase can record what it sent under the task's id. */
	task: TaskRef;
	input: unknown;
	answer?: string;
}

export type Phase = (context: PhaseContext) => Promise<Move>;

/** A versioned task kind. Its phases are a workflow's steps, and `first` is the phase a new task starts in. */
export interface Kind {
	name: string;
	version: number;
	first: string;
	phases: Readonly<Record<string, Phase>>;
}

export interface LiveTask {
	id: TaskRef;
	/** The kind's name and version, such as "chat@1". */
	kind: string;
	/** The phase the task is in. */
	step: string;
	/** Its state in the runtime: pending, running, waiting, sleeping or terminal. */
	status: string;
	/** Why the task cannot run, such as migration_failed when its kind's version is no longer installed. */
	blocked?: string;
}

/** Where questions are recorded (the store's questions table, in production). */
export interface QuestionLog {
	/** Records a question, or returns the open one a crashed run already recorded for this task and step. */
	asked(task: TaskRef, step: string, question: string, at: string, choices?: readonly string[]): number;
	/** Records the answer. False when the question is not this task's or already has an answer. */
	answered(task: TaskRef, question: number, text: string, at: string): boolean;
}

export type AnswerResult = "delivered" | "refused";

export interface Runtime {
	start(kind: Kind, input: unknown, parent?: TaskRef): Promise<TaskRef>;
	/** Marks a task to stop. Its child tasks stop with it. */
	stop(task: TaskRef): Promise<"marked" | "finished" | "unknown">;
	/** Answers a question the task is waiting on. */
	answer(task: TaskRef, question: number, text: string): Promise<AnswerResult>;
	live(): Promise<LiveTask[]>;
	close(): Promise<void>;
}
