/**
 * The checks of the spike (ticket 02) on its request log. Pure: no files and no network, so the tests run them on made-up
 * records.
 */

/** Headers that carry a login or a secret. The logging proxy removes them before anything is written. */
const SECRET_HEADERS = new Set(["authorization", "proxy-authorization", "x-api-key", "cookie", "set-cookie"]);

export type HeaderMap = Record<string, string | string[] | undefined>;

/** One line of the request log. */
export interface LogRecord {
	time?: string;
	kind: "request" | "response";
	method?: string;
	url?: string;
	status?: number;
	headers: Record<string, string | string[]>;
	body: string;
}

export interface Finding {
	check: string;
	ok: boolean;
	detail: string;
}

export interface Expectations {
	canary: string;
	systemPrompt: string;
	/** Text that no request may hold, with what it is (the home folder, the machine's name). */
	forbidden: Array<{ label: string; text: string }>;
}

/** The headers without the secret ones, with their names in lower case. */
export function redactHeaders(headers: HeaderMap): Record<string, string | string[]> {
	const kept: Record<string, string | string[]> = {};
	for (const [name, value] of Object.entries(headers)) {
		const key = name.toLowerCase();
		if (value === undefined || SECRET_HEADERS.has(key)) continue;
		kept[key] = value;
	}
	return kept;
}

/** The checks of ticket 02 on the records of one run: the request holds our text, and nothing else of ours. */
export function checkLog(records: readonly LogRecord[], expect: Expectations): Finding[] {
	const bodies = records.filter((record) => record.kind === "request").map((record) => record.body);
	const secretNames = [...new Set(records.flatMap((record) => Object.keys(record.headers)).filter((name) => SECRET_HEADERS.has(name)))];
	const findings: Finding[] = [
		{
			check: "request-logged",
			ok: bodies.length > 0,
			detail: bodies.length > 0 ? `${bodies.length} request(s) reached the proxy` : "no request reached the proxy",
		},
		{ check: "canary", ok: bodies.some((body) => body.includes(expect.canary)), detail: "the canary is in a logged request" },
		{
			check: "system-prompt",
			ok: bodies.some((body) => body.includes(expect.systemPrompt)),
			detail: "our system prompt is in a logged request",
		},
		{
			check: "login-header",
			ok: secretNames.length === 0,
			detail: secretNames.length === 0 ? "the log holds no login header" : `the log holds ${secretNames.join(", ")}`,
		},
	];
	for (const { label, text } of expect.forbidden) {
		if (text.length === 0) continue;
		const leaked = bodies.some((body) => body.includes(text));
		findings.push({
			check: "no-machine-detail",
			ok: !leaked,
			detail: leaked ? `a request holds the ${label}` : `no request holds the ${label}`,
		});
	}
	return findings;
}
