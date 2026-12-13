import { closeSync, openSync, readdirSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { privateFolder } from "../store/files.ts";
import { CONFIG } from "../config.ts";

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

const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.log$/;
const DAY_MS = 86_400_000;

/**
 * The app log: one file per day (UTC) in `dir`, each line a JSON event. Files older than `keepDays` (set in config.json) are removed when a
 * new day's first event is written. Files are created with mode 0600 in a 0700 folder.
 */
export function openAppLog(options: { dir: string; now?: () => Date; keepDays?: number }): AppLog {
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
					prunedOn = day;
				}
				appendLine(join(options.dir, `${day}.log`), `${JSON.stringify(entryOf(event, now))}\n`);
			} catch {
				process.stderr.write("private-ai: the app log could not be written\n");
			}
		},
	};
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
