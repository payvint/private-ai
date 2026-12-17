/**
 * The public writer (architecture, sections 3 and 7): writes status and approved coding tasks into the outbox, the one
 * folder in AI_Work the service may write. The file holds only the values of the items it was given, and only when every
 * item is labelled public, so what is written is a function of what was checked.
 */
import { appendFileSync, chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describeFailure, labelFailure } from "./labels.ts";

export class PublicRefused extends Error {}

/** A plain file name: one folder level, no dot at the start, ending in .json. */
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/;

/** One day's public log in the outbox: logs/<YYYY-MM-DD>.jsonl. Only the app log's copy takes this name. */
const LOG_FILE = /^logs\/\d{4}-\d{2}-\d{2}\.jsonl$/;

export interface PublicItem {
	label: unknown;
	value: unknown;
}

export interface PublicFile {
	name: string;
	items: readonly PublicItem[];
}

export interface PublicWriterOptions {
	outbox: string;
	/** Told each refusal. The reason names the item's position and label, never its value. */
	onRefuse?: (reason: string) => void;
}

function refuse(options: PublicWriterOptions, reason: string): never {
	options.onRefuse?.(reason);
	throw new PublicRefused(reason);
}

/** Writes one file into the outbox as a JSON array of the items' values, mode 0644 whatever the umask. Returns the path. */
export function writePublic(options: PublicWriterOptions, file: PublicFile): string {
	if (!FILE_NAME.test(file.name)) refuse(options, "the outbox takes only plain .json file names");
	if (file.items.length === 0) refuse(options, `refused to write ${file.name}: it has no items`);
	const failure = labelFailure(file.items);
	if (failure !== undefined) refuse(options, `refused to write ${file.name}: ${describeFailure(failure)}`);
	mkdirSync(options.outbox, { recursive: true });
	const path = join(options.outbox, file.name);
	writeFileSync(path, `${JSON.stringify(file.items.map((item) => item.value), null, 2)}\n`);
	chmodSync(path, 0o644);
	return path;
}

/**
 * Appends one JSON line per public item to a day's log in the outbox (logs/<day>.jsonl). The same label check as
 * writePublic applies: one item that is not public refuses the whole append. Returns the path.
 */
export function appendPublic(options: PublicWriterOptions, file: PublicFile): string {
	if (!LOG_FILE.test(file.name)) refuse(options, "the outbox takes appended lines only as logs/<day>.jsonl");
	if (file.items.length === 0) refuse(options, `refused to append to ${file.name}: it has no items`);
	const failure = labelFailure(file.items);
	if (failure !== undefined) refuse(options, `refused to append to ${file.name}: ${describeFailure(failure)}`);
	const path = join(options.outbox, file.name);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, file.items.map((item) => `${JSON.stringify(item.value)}\n`).join(""));
	chmodSync(path, 0o644);
	return path;
}
