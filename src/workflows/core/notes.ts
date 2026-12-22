/**
 * Sends the notes while you wait (architecture, section 4; ticket 14). Each sweep looks at the tasks that are not finished, works
 * out which note each is due (notes-rules.ts), and sends it as a reply to your message. A note is recorded before it is sent.
 * Nothing is sent when the task has no message (a scheduled job), when it has replied, or when no channel is connected.
 */
import type { DatabaseSync } from "node:sqlite";
import { errorCode } from "../../channels/telegram/api.ts";
import { startTicker, type Ticker } from "../../core/ticker.ts";
import type { LiveTask, Runtime } from "../../core/runtime/types.ts";
import type { StepPosition } from "../../core/plan-runner.ts";
import type { AppLog } from "../../log/app-log.ts";
import { answeredAt, anchorOf, claimNote, hasNote, hasOpenQuestion, hasReply, latestNote, type NoteKind, releaseNote } from "../../store/notes.ts";
import { fill } from "./text.ts";
import { type Due, dueNote, type NoteFacts, type RuleConfig } from "./notes-rules.ts";
import { type Ports, sendKept } from "./deps.ts";

/** The settings the notes read from config.json, as the rules and the texts need them. */
export interface NotesConfig extends RuleConfig {
	workingText: string;
	workingStepText: string;
	blockedText: string;
	blockedNightText: string;
	resumedText: string;
}

/** What the notes need from the host: the store, the clock, the reply port, the runtime, and the lanes. */
export interface NotesHost {
	db: DatabaseSync;
	log: AppLog;
	now: () => Date;
	ports: Ports;
	runtime: Pick<Runtime, "live">;
	/** When the task's step was queued in a lane and still waits (milliseconds), or undefined. */
	queuedSince: (task: string) => number | undefined;
	/** Whether the nightly run holds the lanes. */
	exclusive: () => boolean;
	/** Whether the night flag is on. */
	night: () => boolean;
	config: NotesConfig;
	/** The step of a live task that belongs to a fixed plan, or undefined for any other task. */
	stepOf?: (task: LiveTask) => StepPosition | undefined;
}

type Notify = NonNullable<Ports["notify"]>;

/** The facts the rules need about one task, read from the store and the lanes. */
function factsOf(host: NotesHost, task: LiveTask, start: number): NoteFacts {
	const db = host.db;
	const id = String(task.id);
	const last = latestNote(db, id);
	const answer = answeredAt(db, id);
	const reference = Math.max(start, last === undefined ? start : Date.parse(last.at), answer === undefined ? start : Date.parse(answer));
	return {
		now: host.now().getTime(),
		start,
		reference,
		queuedSince: host.queuedSince(id),
		blocked: last?.kind === "blocked",
		waiting: task.status === "sleeping" || hasOpenQuestion(db, id),
		night: host.night(),
	};
}

/** The text of a due note. */
function bodyOf(due: Due, host: NotesHost, task: LiveTask): string {
	const config = host.config;
	if (due.kind === "working") {
		const step = host.stepOf?.(task);
		if (step === undefined) return fill(config.workingText, { minutes: due.minutes });
		return fill(config.workingStepText, { minutes: due.minutes, n: step.n, total: step.total, label: step.label });
	}
	if (due.kind === "resumed") return config.resumedText;
	return host.exclusive() ? config.blockedNightText : config.blockedText;
}

/**
 * Records a note, then sends it as a reply to the task's message. A failed send releases the record, so the next sweep tries
 * again. Returns whether the note went out.
 */
async function deliver(host: NotesHost, notify: Notify, task: string, kind: NoteKind, body: string): Promise<boolean> {
	const anchor = anchorOf(host.db, task);
	if (anchor === undefined) return false;
	const id = claimNote(host.db, { task, kind, body, at: host.now().toISOString() });
	try {
		await sendKept(host.db, host.now, notify, anchor.chatId, body, anchor.messageId);
		return true;
	} catch (error) {
		releaseNote(host.db, id);
		host.log.write({ level: "warn", component: "notes", task, code: errorCode(error) });
		return false;
	}
}

/**
 * Called when a queued step of a task starts in its lane, before its work runs. When the task's last note is "blocked", it sends
 * "Working on your task now." now, so the note comes before the reply. The note is recorded before its send begins, so the
 * sweep does not send it again. A failure is logged, and never holds up the step.
 */
export function stepStarted(host: NotesHost, task: string): void {
	const notify = host.ports.notify;
	if (notify === undefined) return;
	try {
		if (latestNote(host.db, task)?.kind !== "blocked") return;
		deliver(host, notify, task, "resumed", host.config.resumedText).catch((error: unknown) => {
			host.log.write({ level: "warn", component: "notes", task, code: errorCode(error) });
		});
	} catch (error) {
		host.log.write({ level: "warn", component: "notes", task, code: errorCode(error) });
	}
}

/** Sends the note one task is due, if any. Returns whether a note went out. */
async function sendDue(host: NotesHost, notify: Notify, task: LiveTask): Promise<boolean> {
	const id = String(task.id);
	const anchor = anchorOf(host.db, id);
	if (anchor === undefined || hasReply(host.db, id)) return false;
	const due = dueNote(factsOf(host, task, Date.parse(anchor.at)), host.config);
	if (due === undefined) return false;
	return deliver(host, notify, id, due.kind, bodyOf(due, host, task));
}

/** One sweep: every unfinished task gets the note it is due. Returns how many notes went out. */
export async function sweepNotes(host: NotesHost): Promise<number> {
	const notify = host.ports.notify;
	if (notify === undefined) return 0;
	let sent = 0;
	for (const task of await host.runtime.live()) {
		// A task the runtime reports as blocked (its kind is no longer installed) does not run, so it gets no note.
		if (task.status === "terminal" || task.blocked !== undefined) continue;
		if (await sendDue(host, notify, task)) sent += 1;
	}
	return sent;
}

/**
 * The note for a task that waits for something outside (ticket 37 uses it): one note, saying what it waits for and how it
 * will check. Sent once per task. Returns whether it went out.
 */
export async function noteOutside(host: NotesHost, task: string, text: string): Promise<boolean> {
	const notify = host.ports.notify;
	if (notify === undefined || hasNote(host.db, task, "outside")) return false;
	return deliver(host, notify, task, "outside", text);
}

/** Runs the sweep on an interval, as the intake's sweep does. */
export function startNotes(host: NotesHost, everyMs: number): Ticker {
	return startTicker({
		everyMs,
		tick: () => sweepNotes(host),
		onError: (error) => host.log.write({ level: "warn", component: "notes", code: errorCode(error) }),
	});
}
