/**
 * The checks of the spike on its request log. Pure: no files and no network, so the tests run them on made-up
 * records.
 */

// The header helpers live in src/privacy/headers.ts; the proxy removes the login headers before anything is written.
export { type HeaderMap, redactHeaders } from "../../src/privacy/headers.ts";
import { isSecretHeader } from "../../src/privacy/headers.ts";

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

/**
 * Check 1: the query signed in with your plan. Claude Code's first message names where its credential came from
 * (`apiKeySource`). "none" means no API key: your plan's sign-in. Any other value is an API key, billed apart from the plan.
 */
export function planSignIn(source: string | undefined): Finding {
	return {
		check: "plan-sign-in",
		ok: source === "none",
		detail: source === undefined ? "no message reports apiKeySource" : `apiKeySource: ${source}`,
	};
}

/** The headers without the secret ones, with their names in lower case. */

/** The checks on the records of one run: the request holds our text, and nothing else of ours. */
export function checkLog(records: readonly LogRecord[], expect: Expectations): Finding[] {
	const bodies = records.filter((record) => record.kind === "request").map((record) => record.body);
	const secretNames = [...new Set(records.flatMap((record) => Object.keys(record.headers)).filter((name) => isSecretHeader(name)))];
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
