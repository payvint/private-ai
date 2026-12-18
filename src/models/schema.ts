/**
 * Structured output (ADR 5): a step with a schema either returns a value that checks against it, or fails. The check
 * is pi-schema's, the same schema that ollama's format mode and Claude's output format receive. Before the check, code
 * repairs two shapes a local model writes instead of the schema's, and a code fence around the whole answer.
 */
import { compile, type JsonSchema } from "@earendil-works/pi-schema";

export type Checked = { ok: true; value: unknown } | { ok: false; reason: string };

/** A schema as pi-schema writes it: `obj` and `arr` give a type, `obj` its properties, `arr` its items, `oneOf` its enum. */
interface Node {
	type?: unknown;
	properties?: Record<string, Node>;
	items?: Node;
	enum?: unknown;
}

type Json = Record<string, unknown>;

/** The text inside one code fence: a leading ``` or ```json line and a trailing ```. Any other text is returned as it is. */
function unfenced(text: string): string {
	const match = /^```(?:json)?[ \t]*\n([\s\S]*?)\n?```$/u.exec(text.trim());
	return match?.[1] ?? text;
}

/** The JSON value in a model's text (one code fence around it is allowed), or a failure when the text is not JSON. */
export function parseText(text: string): Checked {
	try {
		return { ok: true, value: JSON.parse(unfenced(text)) as unknown };
	} catch {
		return { ok: false, reason: "the output is not JSON" };
	}
}

function isPlainObject(value: unknown): value is Json {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The names of the properties of an object schema whose schema has the given type. */
function propertiesOfType(schema: Node, type: string): string[] {
	return Object.entries(schema.properties ?? {})
		.filter(([, property]) => property.type === type)
		.map(([name]) => name);
}

/** The values of a string enum, or undefined for any other schema. */
function stringEnumOf(schema: Node): string[] | undefined {
	if (!Array.isArray(schema.enum) || !schema.enum.every((value) => typeof value === "string")) return undefined;
	return schema.enum as string[];
}

/**
 * One item of a list, repaired: an object with exactly one key K, where K is a value of a string-enum property P of the item's
 * schema and the value of K is an object, becomes `{ [P]: K, ...value }`. Any other item is returned as it is.
 */
function repairItem(itemSchema: Node, item: unknown): unknown {
	if (itemSchema.type !== "object" || itemSchema.properties === undefined || !isPlainObject(item)) return item;
	const keys = Object.keys(item);
	const [key] = keys;
	if (keys.length !== 1 || key === undefined || !isPlainObject(item[key])) return item;
	for (const [name, property] of Object.entries(itemSchema.properties)) {
		if (stringEnumOf(property)?.includes(key) === true) return { [name]: key, ...(item[key] as Json) };
	}
	return item;
}

/** A list of an object schema, repaired: each item takes repairItem, when the schema gives the list an object for its items. */
function repairList(property: Node | undefined, value: unknown): unknown {
	const itemSchema = property?.type === "array" ? property.items : undefined;
	if (itemSchema === undefined || !Array.isArray(value)) return value;
	return value.map((item: unknown) => repairItem(itemSchema, item));
}

/** A bare list as the value of the object's one array property, when the schema has exactly one. Any other value is returned as it is. */
function wrapped(node: Node, value: unknown): unknown {
	const lists = propertiesOfType(node, "array");
	const [only] = lists;
	return lists.length === 1 && only !== undefined && Array.isArray(value) ? { [only]: value } : value;
}

/**
 * A value written in a shape the schema does not give, repaired towards the schema before it is checked. (a) An object schema with
 * exactly one array property takes a bare list as that property's value. (b) Each item of an array property takes the repair of
 * repairItem. Anything the repairs do not fit is returned unchanged, so the check refuses it as before.
 */
export function repairShape(schema: JsonSchema, value: unknown): unknown {
	const node = schema as unknown as Node;
	const object = node.type === "object" ? wrapped(node, value) : value;
	if (!isPlainObject(object)) return value;
	return Object.fromEntries(Object.entries(object).map(([name, list]) => [name, repairList(node.properties?.[name], list)]));
}

/**
 * Whether a value checks against the schema, after it is repaired and coerced towards the schema: a numeric string such as "80"
 * becomes 80, as a model that does not keep to its schema often writes it. A value that cannot be coerced is refused. The step gets
 * the coerced value, so code only ever uses what the schema says. The reason names the first failing keyword, never the value.
 */
export function checkAgainst(schema: JsonSchema, value: unknown): Checked {
	const result = compile(schema, { coerce: true }).parse(repairShape(schema, value));
	if (result.ok) return { ok: true, value: result.value };
	const first = result.errors[0];
	return { ok: false, reason: `the output does not match the schema${first ? ` (${first.keyword ?? "check"})` : ""}` };
}
