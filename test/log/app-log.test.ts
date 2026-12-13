import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAppLog } from "../../src/log/app-log.ts";
import { modeOf, scratchFolder } from "../helpers.ts";

const NOW = new Date("2026-12-13T10:00:00.000Z");

function linesOf(path: string): Array<Record<string, unknown>> {
	return readFileSync(path, "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("openAppLog", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let dir: string;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-log-");
		dir = join(scratch.path, "logs");
	});
	afterEach(() => {
		vi.restoreAllMocks();
		scratch.remove();
	});

	it("writes one JSON line per event into the day's file, with the folder and file private", () => {
		const log = openAppLog({ dir, now: () => NOW });
		log.write({ level: "info", component: "service", task: "t1", step: "2", code: "started" });
		log.write({ level: "error", component: "store", code: "DB_BUSY" });
		const file = join(dir, "2026-12-13.log");
		expect(modeOf(dir)).toBe(0o700);
		expect(modeOf(file)).toBe(0o600);
		expect(linesOf(file)).toEqual([
			{ time: "2026-12-13T10:00:00.000Z", level: "info", component: "service", task: "t1", step: "2", code: "started" },
			{ time: "2026-12-13T10:00:00.000Z", level: "error", component: "store", code: "DB_BUSY" },
		]);
	});

	it("keeps an error's code and its stack frames, but never its message", () => {
		const log = openAppLog({ dir, now: () => NOW });
		const error = Object.assign(new Error("the private text 7431"), { code: "ERR_SAMPLE" });
		log.write({ level: "error", component: "store", error });
		const file = join(dir, "2026-12-13.log");
		expect(readFileSync(file, "utf8")).not.toContain("the private text 7431");
		const [entry] = linesOf(file);
		expect(entry?.code).toBe("ERR_SAMPLE");
		const stack = entry?.stack as string[];
		expect(stack.length).toBeGreaterThan(0);
		expect(stack.every((frame) => frame.trimStart().startsWith("at "))).toBe(true);
	});

	it("takes the code from the error when the event has none, and keeps no stack for a plain value", () => {
		const log = openAppLog({ dir, now: () => NOW });
		log.write({ level: "warn", component: "queue", error: Object.assign(new Error("x"), { code: "ETIMEDOUT" }) });
		log.write({ level: "warn", component: "queue", error: "just a string" });
		const [withCode, plain] = linesOf(join(dir, "2026-12-13.log"));
		expect(withCode?.code).toBe("ETIMEDOUT");
		expect(plain).not.toHaveProperty("stack");
		expect(plain).not.toHaveProperty("code");
	});

	it("removes day files older than 30 days when a new day's first event is written", () => {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "2026-11-12.log"), "too old\n");
		writeFileSync(join(dir, "2026-11-13.log"), "kept\n");
		writeFileSync(join(dir, "notes.txt"), "not a day file\n");
		const log = openAppLog({ dir, now: () => NOW });
		log.write({ level: "info", component: "service" });
		expect(readdirSync(dir).sort()).toEqual(["2026-11-13.log", "2026-12-13.log", "notes.txt"]);
	});

	it("uses the real clock, and the UTC day, when no clock is given", () => {
		const log = openAppLog({ dir });
		log.write({ level: "info", component: "service" });
		const today = new Date().toISOString().slice(0, 10);
		expect(linesOf(join(dir, `${today}.log`))[0]).toMatchObject({ component: "service" });
	});

	it("never throws when the file can't be written, and says so on stderr", () => {
		const log = openAppLog({ dir, now: () => NOW });
		rmSync(dir, { recursive: true, force: true });
		const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		expect(() => log.write({ level: "error", component: "store", code: "DB_BUSY" })).not.toThrow();
		expect(stderr).toHaveBeenCalledWith("private-ai: the app log could not be written\n");
	});
});
