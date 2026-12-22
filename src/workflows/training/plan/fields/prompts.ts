/**
 * The rules the local model gets to read a comment on the fields Claude may see (ticket 19). They are prose, so they sit in code next
 * to the op that uses them. The model answers in the schema given with the call (workflows/training/plan/fields/schema.ts).
 */
import { CONFIG } from "../../../../config.ts";

/** The rules, followed by the list of the fields, each with its name and its words. */
export function fieldsRules(): string {
	const list = Object.entries(CONFIG.training.brief.fields).map(([name, field]) => `- ${name}: ${field.description}`);
	return [
		"You read a person's comment on the fields of their training that an AI service may see. Return only the JSON of the schema.",
		"The comment to read is the text after the line Input:, at the end.",
		"1. on: the names of the fields the comment asks to share. 2. off: the names of the fields it asks not to share.",
		"3. Copy names only from this list, exactly as written. Leave out any field the comment does not mention.",
		"The fields:",
		...list,
	].join("\n");
}

/** The goal of the reading, in the words the model gets with its rules. */
export const FIELDS_GOAL = "Return the on and off lists of field names, from the list given.";
