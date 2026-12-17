/**
 * The service's status (architecture, section 2): the live release and version, uptime, the lanes, recent errors as codes, and the mode.
 * It is written to the outbox through the public writer, so every field is public and a file that isn't public is refused.
 * It holds no message text: an error appears only as its code. `npm run status` reads it, and tolerates a file that is
 * missing, stale or half-written, since the writer is not atomic.
 */
import { existsSync, readFileSync } from "node:fs";
import { CONFIG } from "../config.ts";
import type { AppEvent, AppLog } from "../log/app-log.ts";
import { writePublic } from "../privacy/public-writer.ts";

/** A code is a short word such as `lane.timeout`. Anything else is shown as `unknown`. */
const CODE = /^[a-z][a-z0-9_.]{0,63}$/;

export function codeOf(value: unknown): string {
	return typeof value === "string" && CODE.test(value) ? value : "unknown";
}

export interface ErrorEntry {
	at: string;
	code: string;
}

/** The last errors, newest last, up to the number kept in config.json. */
export class ErrorRing {
	private readonly entries: ErrorEntry[] = [];
	private readonly keep: number;

	constructor(keep: number = CONFIG.service.errorsKept) {
		this.keep = keep;
	}

	add(code: string, at: string): void {
		this.entries.push({ at, code: codeOf(code) });
		if (this.entries.length > this.keep) this.entries.splice(0, this.entries.length - this.keep);
	}

	list(): ErrorEntry[] {
		return [...this.entries];
	}
}

/** A log that also keeps the code of every error it writes, for the status. The file gets every event as before. */
export function recordingLog(log: AppLog, ring: ErrorRing, now: () => Date): AppLog {
	return {
		write(event: AppEvent): void {
			if (event.level === "error") ring.add(event.code ?? "unknown", now().toISOString());
			log.write(event);
		},
	};
}

export interface LaneCount {
	waiting: number;
	running: number;
}

export interface Status {
	written: string;
	/** The release folder's name, such as 20261216180042-0.1.0. Missing in a status written before the field was added. */
	release?: string;
	version: string;
	startedAt: string;
	uptimeSeconds: number;
	lanes: Record<"local" | "claude", LaneCount>;
	/** "claude" is the normal mode; "paused" while you have paused the service. Local mode comes in ticket 26. */
	mode: "claude" | "paused";
	errors: ErrorEntry[];
}

export interface StatusInput {
	release: string;
	version: string;
	startedAt: Date;
	now: Date;
	lanes: Record<"local" | "claude", LaneCount>;
	paused: boolean;
	errors: ErrorEntry[];
}

export function buildStatus(input: StatusInput): Status {
	return {
		written: input.now.toISOString(),
		release: input.release,
		version: input.version,
		startedAt: input.startedAt.toISOString(),
		uptimeSeconds: Math.max(0, Math.floor((input.now.getTime() - input.startedAt.getTime()) / 1000)),
		lanes: input.lanes,
		mode: input.paused ? "paused" : "claude",
		errors: input.errors,
	};
}

/** The release line `npm run status` shows. A status written before the release was recorded has none, and says so. */
export function releaseLine(status: Status): string {
	return status.release === undefined
		? "release not recorded: the running release is older than this line. npm run deploy records it."
		: `release ${status.release}`;
}

/** Writes the status to the outbox. The file holds one item, labelled public, so the public writer accepts it. */
export function writeStatus(outbox: string, status: Status): string {
	return writePublic(
		{ outbox },
		{ name: CONFIG.service.statusFile, items: [{ label: "public", value: status }] },
	);
}

export type StatusRead =
	| { state: "missing" }
	| { state: "unreadable" }
	| { state: "stale"; status: Status; ageSeconds: number }
	| { state: "ok"; status: Status; ageSeconds: number };

/** Reads the status file as `npm run status` shows it. Half a file, or a file of another shape, is "unreadable", not a crash. */
export function readStatus(path: string, now: Date): StatusRead {
	if (!existsSync(path)) return { state: "missing" };
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return { state: "unreadable" };
	}
	const first = Array.isArray(parsed) ? parsed[0] : undefined;
	if (!isStatus(first)) return { state: "unreadable" };
	const ageSeconds = Math.max(0, Math.floor((now.getTime() - Date.parse(first.written)) / 1000));
	return ageSeconds > CONFIG.service.statusStaleSeconds
		? { state: "stale", status: first, ageSeconds }
		: { state: "ok", status: first, ageSeconds };
}

function isStatus(value: unknown): value is Status {
	if (typeof value !== "object" || value === null) return false;
	const status = value as Partial<Status>;
	return (
		typeof status.written === "string" &&
		!Number.isNaN(Date.parse(status.written)) &&
		typeof status.version === "string" &&
		typeof status.uptimeSeconds === "number" &&
		Array.isArray(status.errors)
	);
}
