import { describe, expect, it } from "vitest";
import { renderProfile, sbplString } from "../../src/host/sandbox.ts";

const paths = {
	aiWork: "/Users/example/AI_Work",
	outbox: "/Users/example/AI_Work/private-ai-live/outbox",
	claudeSteps: "/private/tmp/private-ai-steps",
	guarded: ["/Users/example/Library/Application Support/private-ai/host.sb", "/Users/example/Library/LaunchAgents/ai.p.plist"],
};

describe("renderProfile", () => {
	it("denies writes into AI_Work, allows the outbox after that, and denies its own files last", () => {
		const lines = renderProfile(paths).split("\n");
		expect(lines[0]).toBe("(version 1)");
		expect(lines[1]).toBe("(allow default)");
		expect(lines[2]).toBe('(deny file-write* (subpath "/Users/example/AI_Work"))');
		expect(lines[3]).toBe('(allow file-write* (subpath "/Users/example/AI_Work/private-ai-live/outbox"))');
		expect(lines[4]).toBe('(allow file-write* (subpath "/private/tmp/private-ai-steps"))');
		expect(lines[5]).toBe(
			'(deny file-write* (literal "/Users/example/Library/Application Support/private-ai/host.sb"))',
		);
		expect(lines[6]).toBe('(deny file-write* (literal "/Users/example/Library/LaunchAgents/ai.p.plist"))');
		expect(lines.at(-1)).toBe("");
	});

	it("ends with a newline and has no guarded lines when none are given", () => {
		const text = renderProfile({ ...paths, guarded: [] });
		expect(text.endsWith(")\n")).toBe(true);
		expect(text.split("\n")).toHaveLength(6);
	});
});

describe("sbplString", () => {
	it("quotes an absolute path", () => {
		expect(sbplString("/tmp/x")).toBe('"/tmp/x"');
	});

	it("refuses a relative path", () => {
		expect(() => sbplString("relative/path")).toThrow("absolute");
	});

	it("refuses a quote, a backslash or a line break, which would change the rule", () => {
		expect(() => sbplString('/tmp/a"b')).toThrow("cannot hold");
		expect(() => sbplString("/tmp/a\\b")).toThrow("cannot hold");
		expect(() => sbplString("/tmp/a\nb")).toThrow("cannot hold");
	});
});
