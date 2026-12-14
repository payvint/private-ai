import { describe, expect, it } from "vitest";
import { assertOnThisMac } from "../../src/privacy/local-url.ts";
import { isSecretHeader, redactHeaders } from "../../src/privacy/headers.ts";

describe("header redaction", () => {
	it("drops the login headers, whatever their case, and keeps the rest in lower case", () => {
		const kept = redactHeaders({
			Authorization: "Bearer x",
			"X-Api-Key": "k",
			Cookie: "c=1",
			"Set-Cookie": "s=1",
			"Content-Type": "application/json",
			"X-Trace": ["a", "b"],
			Gone: undefined,
		});
		expect(kept).toStrictEqual({ "content-type": "application/json", "x-trace": ["a", "b"] });
	});

	it("names the login headers", () => {
		expect(isSecretHeader("authorization")).toBe(true);
		expect(isSecretHeader("content-type")).toBe(false);
	});
});

describe("the local-URL check", () => {
	it("accepts this Mac's loopback names, with a port and a path", () => {
		expect(() => assertOnThisMac("http://127.0.0.1:11434")).not.toThrow();
		expect(() => assertOnThisMac("http://localhost")).not.toThrow();
		expect(() => assertOnThisMac("http://127.0.0.1:11435/api/chat")).not.toThrow();
	});

	it("refuses any other host, scheme or a missing address", () => {
		for (const url of ["http://192.168.1.5:11434", "https://127.0.0.1", "http://example.com", "http://127.0.0.1.evil.com", "", "http://evil.example/http://127.0.0.1", "xhttp://localhost:11434"]) {
			expect(() => assertOnThisMac(url)).toThrow("the local model must answer from this Mac");
		}
	});
});
