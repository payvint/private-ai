import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatEntry, recentEntries } from "../../src/log/public-logs.ts";

const SCRIPT = join(process.cwd(), "scripts", "logs.ts");
let base = "";
let dir = "";

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "private-ai-logs-test-"));
	dir = join(base, "outbox", "logs");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "2026-12-12.jsonl"), '{"time":"t0","level":"info","component":"old","code":"old.one"}\n');
	writeFileSync(
		join(dir, "2026-12-13.jsonl"),
		'{"time":"t1","level":"warn","component":"gateway","code":"call.failed","task":"t1"}\n{"not json\n{"time":"t2","level":"error","component":"host","code":"host.start"}\n',
	);
	writeFileSync(join(dir, "notes.txt"), "ignored\n");
});

afterEach(() => {
	rmSync(base, { recursive: true, force: true });
});

describe("recentEntries and formatEntry", () => {
	it("returns the last entries, oldest first, from the newest files, skipping bad lines", () => {
		expect(recentEntries(dir, 2).map((entry) => entry.code)).toEqual(["call.failed", "host.start"]);
		expect(recentEntries(dir, 50).map((entry) => entry.code)).toEqual(["old.one", "call.failed", "host.start"]);
	});

	it("reads nothing from a folder that does not exist", () => {
		expect(recentEntries(join(base, "missing"), 5)).toEqual([]);
	});

	it("formats one line: time, level, component, code and task, with - for a missing field", () => {
		expect(formatEntry({ time: "t1", level: "warn", component: "gateway", code: "call.failed", task: "t1" })).toBe("t1 warn gateway call.failed t1");
		expect(formatEntry({ time: "t2", level: "error", component: "host" })).toBe("t2 error host - -");
	});
});

describe("npm run logs", () => {
	const run = (args: string[]) =>
		spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings=ExperimentalWarning", SCRIPT, ...args], {
			env: { ...process.env, PRIVATE_AI_OUTBOX: join(base, "outbox") },
			encoding: "utf8",
		});

	it("prints the last 50 entries by default, one line each", () => {
		const result = run([]);
		expect(result.status).toBe(0);
		expect(result.stdout.trim().split("\n")).toEqual([
			"t0 info old old.one -",
			"t1 warn gateway call.failed t1",
			"t2 error host host.start -",
		]);
	});

	it("takes --lines N", () => {
		const result = run(["--lines", "1"]);
		expect(result.stdout.trim()).toBe("t2 error host host.start -");
	});

	it("refuses a line count that is not a whole number of 1 or more", () => {
		const result = run(["--lines", "0"]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("--lines takes a whole number");
	});
});
