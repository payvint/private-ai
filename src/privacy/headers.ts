/**
 * Header redaction for the logging proxy (architecture, section 9): the login headers never reach the call log.
 */
const SECRET_HEADERS = new Set(["authorization", "proxy-authorization", "x-api-key", "cookie", "set-cookie"]);

export type HeaderMap = Record<string, string | string[] | undefined>;

/** The headers without the login ones, names in lower case. */
export function redactHeaders(headers: HeaderMap): Record<string, string | string[]> {
	const kept: Record<string, string | string[]> = {};
	for (const [name, value] of Object.entries(headers)) {
		const key = name.toLowerCase();
		if (value === undefined || SECRET_HEADERS.has(key)) continue;
		kept[key] = value;
	}
	return kept;
}

/** True when a header name is one of the login headers. The spike's log check uses it too. */
export function isSecretHeader(name: string): boolean {
	return SECRET_HEADERS.has(name);
}
