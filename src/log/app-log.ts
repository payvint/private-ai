import { closeSync, existsSync, openSync, readdirSync, rmSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CONFIG } from "../config.ts";
import { appendPublic } from "../privacy/public-writer.ts";
import { privateFolder } from "../store/files.ts";

export type Level = "debug" | "info" | "warn" | "error";

/**
 * One event of the service. There is no free-text message field: an error's message can quote your data, so only its
 * code and its stack frames are kept.
 */
export interface AppEvent {
	level: Level;
	component: string;
	task?: string;
	step?: string;
	code?: string;
	error?: unknown;
}

export interface AppLog {
	/** Appends the event to today's file. Never throws: a log that fails must not take the service down. */
	write(event: AppEvent): void;
}

/** A day file: the app log's `<day>.log`, or its public copy's `<day>.jsonl` in the outbox. */
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.(log|jsonl)$/;
const DAY_MS = 86_400_000;

/**
 * The app log: one file per day (UTC) in `dir`, each line a JSON event. Files older than `keepDays` (set in config.json) are removed when a
 * new day's first event is written. Files are created with mode 0600 in a 0700 folder.
 */
export function openAppLog(options: { dir: string; outbox?: string; now?: () => Date; keepDays?: number }): AppLog {
	const clock = options.now ?? (() => new Date());
	const keepDays = options.keepDays ?? CONFIG.logs.keepDays;
	privateFolder(options.dir);
	let prunedOn: string | undefined;
	return {
		write(event) {
			try {
				const now = clock();
				const day = now.toISOString().slice(0, 10);
				if (day !== prunedOn) {
					pruneOldFiles(options.dir, day, keepDays);
					prunePublicCopy(options.outbox, day, keepDays);
					prunedOn = day;
				}
				const entry = entryOf(event, now);
				appendLine(join(options.dir, `${day}.log`), `${JSON.stringify(entry)}\n`);
				copyToOutbox(options.outbox, day, entry);
			} catch {
				process.stderr.write("private-ai: the app log could not be written\n");
			}
		},
	};
}

/**
 * The fields the public copy keeps. An event's message is never in the app log, and no other field is copied. Stack frames
 * name files by their full path, which holds your home folder, so the copy says `~` instead: Claude Code can read the outbox.
 */
function publicCopyOf(entry: Record<string, unknown>, home: string = homedir()): Record<string, unknown> {
	const { time, level, component, code, task, step } = entry;
	const stack = Array.isArray(entry.stack) ? entry.stack.map((frame) => String(frame).split(home).join("~")) : undefined;
	return { time, level, component, code, task, step, stack };
}

/** Removes the public copy's old day files, as the app log's own are removed. */
function prunePublicCopy(outbox: string | undefined, today: string, keepDays: number): void {
	if (outbox === undefined) return;
	const dir = join(outbox, "logs");
	if (existsSync(dir)) pruneOldFiles(dir, today, keepDays);
}

/** Appends the public copy to the outbox. A failed copy is reported on stderr and never fails the app log. */
function copyToOutbox(outbox: string | undefined, day: string, entry: Record<string, unknown>): void {
	if (outbox === undefined) return;
	try {
		appendPublic({ outbox }, { name: `logs/${day}.jsonl`, items: [{ label: "public", value: publicCopyOf(entry) }] });
	} catch {
		process.stderr.write("private-ai: the public copy of the app log could not be written\n");
	}
}

function entryOf(event: AppEvent, now: Date): Record<string, unknown> {
	return {
		time: now.toISOString(),
		level: event.level,
		component: event.component,
		task: event.task,
		step: event.step,
		code: event.code ?? codeOf(event.error),
		stack: framesOf(event.error),
	};
}

function codeOf(error: unknown): string | undefined {
	if (error instanceof Error && "code" in error && typeof error.code === "string") return error.code;
	return undefined;
}

/** The stack's frames, which name functions and places but not the message, so no text of the error is kept. */
function framesOf(error: unknown): string[] | undefined {
	if (!(error instanceof Error) || error.stack === undefined) return undefined;
	const frames = error.stack.split("\n").filter((line) => /^\s+at /.test(line));
	return frames.length > 0 ? frames : undefined;
}

function appendLine(path: string, line: string): void {
	const fd = openSync(path, "a", 0o600);
	try {
		writeSync(fd, line);
	} finally {
		closeSync(fd);
	}
}

/** Removes the day files dated more than `keepDays` before `today`. Other names in the folder are left alone. */
function pruneOldFiles(dir: string, today: string, keepDays: number): void {
	const oldest = Date.parse(today) - keepDays * DAY_MS;
	for (const name of readdirSync(dir)) {
		if (!DAY_FILE.test(name)) continue;
		if (Date.parse(name.slice(0, 10)) < oldest) rmSync(join(dir, name));
	}
}
