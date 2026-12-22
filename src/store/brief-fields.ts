/**
 * The fields of the training brief that Claude may see (ticket 19): a private profile fact, kept as versions, whose body is the list of
 * the allowed field names as JSON. Undefined means you have not answered yet; an empty list means you allowed none. A body that is not a
 * list of known names reads as no answer, so nothing is public.
 */
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../config.ts";
import { getMemory } from "./memory.ts";

/** The memory item that holds the allowed fields. */
export const BRIEF_FIELDS_ID = "profile.briefFields";

/** The names of the fields Claude may see, in config's order. */
export const BRIEF_FIELD_NAMES: readonly string[] = Object.keys(CONFIG.training.brief.fields);

/** The list a stored body holds, or undefined when it is not JSON, or not a list of known field names. */
function listOf(body: string): string[] | undefined {
	let value: unknown;
	try {
		value = JSON.parse(body);
	} catch {
		return undefined;
	}
	const known = Array.isArray(value) && value.every((name) => BRIEF_FIELD_NAMES.includes(name as string));
	return known ? (value as string[]) : undefined;
}

/** The allowed field names, or undefined when you have not answered (or the stored answer is not a list of known names). */
export function briefFields(db: DatabaseSync): string[] | undefined {
	const item = getMemory(db, BRIEF_FIELDS_ID);
	return item === undefined ? undefined : listOf(item.body);
}
