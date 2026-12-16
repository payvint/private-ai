/**
 * Structured output (ADR 5): a step with a schema either returns a value that checks against it, or fails. The check
 * is pi-schema's, the same schema that ollama's format mode and Claude's output format receive.
 */
import { compile, type JsonSchema } from "@earendil-works/pi-schema";

export type Checked = { ok: true; value: unknown } | { ok: false; reason: string };

/** The JSON value in a model's text, or a failure when the text is not JSON. */
export function parseText(text: string): Checked {
	try {
		return { ok: true, value: JSON.parse(text) as unknown };
	} catch {
		return { ok: false, reason: "the output is not JSON" };
	}
}

/**
 * Whether a value checks against the schema, after it is coerced towards the schema: a numeric string such as "80" becomes 80, as a
 * model that does not keep to its schema often writes it. A value that cannot be coerced is refused. The step gets the coerced
 * value, so code only ever uses what the schema says. The reason names the first failing keyword, never the value.
 */
export function checkAgainst(schema: JsonSchema, value: unknown): Checked {
	const result = compile(schema, { coerce: true }).parse(value);
	if (result.ok) return { ok: true, value: result.value };
	const first = result.errors[0];
	return { ok: false, reason: `the output does not match the schema${first ? ` (${first.keyword ?? "check"})` : ""}` };
}
