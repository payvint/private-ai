/** True for a plain object (not an array): what JSON from Telegram or from our own files parses to, before its fields are checked. */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
