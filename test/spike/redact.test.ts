import { describe, expect, it } from "vitest";
import { checkLog, type LogRecord, planSignIn, redactHeaders } from "../../scripts/spike/redact.ts";

/** Made-up expectations: the tests check the logic, not the spike's real prompt. */
const EXPECT = {
	canary: "canary-test-1",
	systemPrompt: "system text for the test",
	forbidden: [{ label: "home folder", text: "/Users/someone" }],
};

function request(body: string, headers: Record<string, string | string[]> = {}): LogRecord {
	return { kind: "request", headers, body };
}

function response(headers: Record<string, string | string[]>): LogRecord {
	return { kind: "response", status: 200, headers, body: "" };
}

function byCheck(findings: ReturnType<typeof checkLog>, check: string) {
	return findings.filter((finding) => finding.check === check);
}

describe("redactHeaders", () => {
	it("drops login and secret headers in any case, and keeps the rest in lower case", () => {
		const kept = redactHeaders({
			Authorization: "Bearer test-token",
			"X-Api-Key": "test-key",
			Cookie: "a=b",
			"Set-Cookie": "c=d",
			"Proxy-Authorization": "test",
			"Content-Type": "application/json",
			"Anthropic-Version": ["2023-06-01"],
			Missing: undefined,
		});
		expect(kept).toEqual({ "content-type": "application/json", "anthropic-version": ["2023-06-01"] });
	});
});

describe("checkLog", () => {
	const clean = [
		request(`${EXPECT.systemPrompt} and ${EXPECT.canary}`, { "content-type": "application/json" }),
		response({ "content-type": "text/event-stream" }),
	];

	it("passes a clean run", () => {
		expect(checkLog(clean, EXPECT).every((finding) => finding.ok)).toBe(true);
	});

	it("fails when no request reached the proxy", () => {
		expect(byCheck(checkLog([], EXPECT), "request-logged")[0]?.ok).toBe(false);
	});

	it("fails when the canary is missing from the request", () => {
		const findings = checkLog([request(EXPECT.systemPrompt)], EXPECT);
		expect(byCheck(findings, "canary")[0]?.ok).toBe(false);
		expect(byCheck(findings, "system-prompt")[0]?.ok).toBe(true);
	});

	it("fails when our system prompt is missing from the request", () => {
		const findings = checkLog([request(EXPECT.canary)], EXPECT);
		expect(byCheck(findings, "system-prompt")[0]?.ok).toBe(false);
	});

	it("fails when a login header reaches the log, in either direction", () => {
		const inRequest = checkLog([request(`${EXPECT.systemPrompt} ${EXPECT.canary}`, { authorization: "Bearer test" })], EXPECT);
		expect(byCheck(inRequest, "login-header")[0]?.ok).toBe(false);
		const inResponse = checkLog([...clean, response({ "x-api-key": "test" })], EXPECT);
		expect(byCheck(inResponse, "login-header")[0]?.ok).toBe(false);
	});

	it("fails when a request holds a forbidden machine detail, and names what it is", () => {
		const findings = checkLog([request(`${EXPECT.systemPrompt} ${EXPECT.canary} /Users/someone/work`)], EXPECT);
		const leak = byCheck(findings, "no-machine-detail")[0];
		expect(leak?.ok).toBe(false);
		expect(leak?.detail).toContain("home folder");
	});

	it("passes the machine-detail check when the forbidden text is absent", () => {
		const findings = checkLog(clean, EXPECT);
		expect(byCheck(findings, "no-machine-detail")[0]?.ok).toBe(true);
	});

	it("skips a forbidden text that is empty, which would match everything", () => {
		const findings = checkLog(clean, { ...EXPECT, forbidden: [{ label: "empty", text: "" }] });
		expect(byCheck(findings, "no-machine-detail")).toHaveLength(0);
	});
});

describe("planSignIn", () => {
	it("passes only when no API key is in use, which is the plan's sign-in", () => {
		expect(planSignIn("none")).toEqual({ check: "plan-sign-in", ok: true, detail: "apiKeySource: none" });
		expect(planSignIn("ANTHROPIC_API_KEY").ok).toBe(false);
		expect(planSignIn("/login managed key").ok).toBe(false);
		expect(planSignIn(undefined)).toEqual({ check: "plan-sign-in", ok: false, detail: "no message reports apiKeySource" });
	});
});
