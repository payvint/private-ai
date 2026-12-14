import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPaused, pauseFlag, setPaused } from "../../src/host/control.ts";

let live: string;

beforeEach(() => {
	live = mkdtempSync(join(tmpdir(), "private-ai-control-"));
});

afterEach(() => {
	rmSync(live, { recursive: true, force: true });
});

describe("pause and resume", () => {
	it("pauses by writing the flag, and resumes by removing it", () => {
		expect(isPaused(live)).toBe(false);
		setPaused(live, true);
		expect(isPaused(live)).toBe(true);
		expect(readFileSync(pauseFlag(live), "utf8")).toBe("paused\n");
		setPaused(live, false);
		expect(isPaused(live)).toBe(false);
	});

	it("resumes without error when it is not paused", () => {
		expect(() => setPaused(live, false)).not.toThrow();
	});
});
