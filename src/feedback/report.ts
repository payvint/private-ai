/**
 * `npm run feedback` (ticket 27, pulled forward): your feedback, each with the task it points to, the messages of that task, its
 * replies and the answers its model calls gave. It reads the store and prints plain lines. The lines are for your terminal only: the
 * output holds your private messages, so inside Claude Code it refuses (runFeedback).
 */
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../config.ts";
import { feedbackEntries } from "../store/feedback.ts";
import { type Row, text } from "../store/rows.ts";
import { kindOfTask } from "../store/tasks.ts";

/** One model call of the task: its step, and what it answered (null when it answered nothing). */
export interface CallLine {
	step: string;
	response: string | null;
}

/** One feedback message, with what it points to. */
export interface ReportEntry {
	id: number;
	/** When you sent the feedback, as an ISO string. */
	at: string;
	text: string;
	taskId?: string | undefined;
	kind?: string | undefined;
	/** Your messages that started the task (or the message a reading read). */
	origins: string[];
	/** The messages the bot sent for the task. */
	replies: string[];
	calls: CallLine[];
}

/** A response longer than this is cut, so the report stays readable. */
const RESPONSE_CHARS = 300;
const DAY_MS = 86_400_000;
const PRIVATE_TEXT = "npm run feedback shows your private messages: run it in your own terminal.";
const DAYS_TEXT = "--days takes a whole number of days, such as --days 3.";

/** A moment in a zone, such as 15/12/2026, 08:00 (undefined zone = the Mac's). */
export function localTime(iso: string, zone: string | undefined): string {
	return new Intl.DateTimeFormat(CONFIG.time.locale, {
		timeZone: zone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	}).format(new Date(iso));
}

/** A response, cut to RESPONSE_CHARS characters and an ellipsis when it is longer. */
function cut(response: string): string {
	const chars = [...response];
	return chars.length > RESPONSE_CHARS ? `${chars.slice(0, RESPONSE_CHARS).join("")}…` : response;
}

function entryLines(entry: ReportEntry, zone: string | undefined): string[] {
	const task = entry.taskId === undefined ? "no task" : `task ${entry.taskId} (${entry.kind ?? "no kind"})`;
	return [
		`#${entry.id} ${localTime(entry.at, zone)} · ${task}`,
		`  you: ${entry.text}`,
		...entry.origins.map((message) => `  your message: ${message}`),
		...entry.replies.map((reply) => `  reply: ${reply}`),
		...entry.calls.map((call) => `  ${call.step}: ${call.response === null ? "(no response)" : cut(call.response)}`),
	];
}

/** The report's plain lines, oldest entry first. With no entries it says so: the days looked back, or "yet" when every entry was asked for. */
export function reportLines(entries: readonly ReportEntry[], options: { zone: string | undefined; days?: number | undefined }): string[] {
	if (entries.length === 0) {
		return [options.days === undefined ? "No feedback yet." : `No feedback in the last ${options.days} days.`];
	}
	return entries.flatMap((entry) => entryLines(entry, options.zone));
}

/** The messages of a task that are the bot's replies, or else your messages that started it, oldest first. */
function messagesOf(db: DatabaseSync, task: string, replies: boolean): string[] {
	const role = replies ? "tm.role = 'reply'" : "tm.role <> 'reply'";
	return db
		.prepare(
			`SELECT h.text FROM task_messages tm JOIN chat_history h ON h.chat_id = tm.chat_id AND h.message_id = tm.message_id WHERE tm.task_id = ? AND ${role} ORDER BY tm.at, tm.rowid`,
		)
		.all(task)
		.map((row) => text(row, "text"));
}

/** The model calls of a task, oldest first. */
function callsOf(db: DatabaseSync, task: string): CallLine[] {
	return db
		.prepare("SELECT step, response FROM calls WHERE task_id = ? ORDER BY id")
		.all(task)
		.map((row: Row) => ({
			step: row.step === null ? "call" : text(row, "step"),
			response: row.response === null ? null : text(row, "response"),
		}));
}

/** The feedback sent at or after `since` (an ISO string; "" for all of it), with what each points to. */
export function gatherEntries(db: DatabaseSync, since: string): ReportEntry[] {
	return feedbackEntries(db, since).map((row) => {
		const task = row.taskId;
		return {
			id: row.id,
			at: row.at,
			text: row.text,
			taskId: task,
			kind: task === undefined ? undefined : kindOfTask(db, task),
			origins: task === undefined ? [] : messagesOf(db, task, false),
			replies: task === undefined ? [] : messagesOf(db, task, true),
			calls: task === undefined ? [] : callsOf(db, task),
		};
	});
}

/** The window: `--all`, or `--days N` (the config's days when neither is given). Undefined when `--days` is not a whole number. */
function windowOf(argv: readonly string[]): { all: boolean; days: number } | undefined {
	if (argv.includes("--all")) return { all: true, days: 0 };
	const at = argv.indexOf("--days");
	if (at === -1) return { all: false, days: CONFIG.feedback.days };
	const value = argv[at + 1];
	return value !== undefined && /^[1-9]\d*$/u.test(value) ? { all: false, days: Number(value) } : undefined;
}

/** What the service's database says when it cannot be opened for this script. Any other error is not ours to explain, so it is thrown. */
function openMessage(error: unknown): string {
	const code = error instanceof Error ? error.message : "";
	if (code === "store.missing") return "The service has no database yet. Start it first: npm run deploy, then npm run status.";
	if (code === "store.version_mismatch") return "The service's database is at another version than this checkout. Deploy this checkout first: npm run deploy.";
	throw error;
}

export interface FeedbackDeps {
	now: Date;
	/** The zone the times are shown in (undefined = the Mac's). */
	zone: string | undefined;
	/** Opens the service's database. Called only when the report runs. */
	open: () => DatabaseSync;
}

export interface FeedbackRun {
	lines: string[];
	errors: string[];
	exitCode: number;
}

/**
 * Runs the report. Inside Claude Code (CLAUDECODE set) it refuses first, before anything is read or opened. A bad window, or a database
 * that is missing or at another version, is an error with exit code 1; any other failure is thrown.
 */
export function runFeedback(argv: readonly string[], env: Record<string, string | undefined>, deps: FeedbackDeps): FeedbackRun {
	if (env.CLAUDECODE) return { lines: [], errors: [PRIVATE_TEXT], exitCode: 1 };
	const window = windowOf(argv);
	if (window === undefined) return { lines: [], errors: [DAYS_TEXT], exitCode: 1 };
	let db: DatabaseSync;
	try {
		db = deps.open();
	} catch (error) {
		return { lines: [], errors: [openMessage(error)], exitCode: 1 };
	}
	try {
		const since = window.all ? "" : new Date(deps.now.getTime() - window.days * DAY_MS).toISOString();
		const entries = gatherEntries(db, since);
		return { lines: reportLines(entries, { zone: deps.zone, days: window.all ? undefined : window.days }), errors: [], exitCode: 0 };
	} finally {
		db.close();
	}
}
