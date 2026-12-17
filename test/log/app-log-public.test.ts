import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAppLog } from "../../src/log/app-log.ts";
import { scratchFolder } from "../helpers.ts";

const NOW = new Date("2026-12-13T10:00:00.000Z");

function publicLines(path: string): Array<Record<string, unknown>> {
	return readFileSync(path, "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("the public copy of the app log", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let dir: string;
	let outbox: string;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-public-log-");
		dir = join(scratch.path, "logs");
		outbox = join(scratch.path, "outbox");
	});
	afterEach(() => {
		vi.restoreAllMocks();
		scratch.remove();
	});

	it("copies each event to outbox/logs/<day>.jsonl with the app log's fields only", () => {
		const log = openAppLog({ dir, outbox, now: () => NOW });
		const error = new Error("a message that quotes your data");
		error.stack = "Error: a message that quotes your data\n    at run (/x/host.ts:1:2)";
		log.write({ level: "error", component: "gateway", task: "t1", step: "2", code: "call.threw", error });
		const copy = join(outbox, "logs", "2026-12-13.jsonl");
		expect(publicLines(copy)).toEqual([
			{
				time: "2026-12-13T10:00:00.000Z",
				level: "error",
				component: "gateway",
				code: "call.threw",
				task: "t1",
				step: "2",
				stack: ["    at run (/x/host.ts:1:2)"],
			},
		]);
		expect(readFileSync(copy, "utf8")).not.toContain("a message that quotes");
		expect(readFileSync(join(dir, "2026-12-13.log"), "utf8")).toContain("call.threw");
	});

	it("writes your home folder as ~ in the copy's stack frames, and keeps the full path in the app log", () => {
		const log = openAppLog({ dir, outbox, now: () => NOW });
		const error = new Error("boom");
		error.stack = `Error: boom\n    at run (${homedir()}/AI_Work/private-ai-live/host.ts:1:2)`;
		log.write({ level: "error", component: "host", code: "host.failed", error });
		const [line] = publicLines(join(outbox, "logs", "2026-12-13.jsonl"));
		expect(line?.stack).toEqual(["    at run (~/AI_Work/private-ai-live/host.ts:1:2)"]);
		expect(readFileSync(join(dir, "2026-12-13.log"), "utf8")).toContain(homedir());
	});

	it("removes the copy's old day files as the app log's are removed", () => {
		mkdirSync(join(outbox, "logs"), { recursive: true });
		writeFileSync(join(outbox, "logs", "2026-11-01.jsonl"), "{}\n");
		writeFileSync(join(outbox, "logs", "notes.txt"), "kept");
		const log = openAppLog({ dir, outbox, now: () => NOW, keepDays: 7 });
		log.write({ level: "info", component: "host", code: "host.start" });
		expect(() => readFileSync(join(outbox, "logs", "2026-11-01.jsonl"))).toThrow();
		expect(readFileSync(join(outbox, "logs", "notes.txt"), "utf8")).toBe("kept");
	});

	it("writes no copy when no outbox is given", () => {
		const log = openAppLog({ dir, now: () => NOW });
		log.write({ level: "info", component: "host", code: "host.start" });
		expect(readFileSync(join(dir, "2026-12-13.log"), "utf8")).toContain("host.start");
		expect(() => readFileSync(join(outbox, "logs", "2026-12-13.jsonl"))).toThrow();
	});

	it("a failed copy does not fail the app log, and is reported on stderr", () => {
		writeFileSync(outbox, "not a folder");
		const errors = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		const log = openAppLog({ dir, outbox, now: () => NOW });
		log.write({ level: "info", component: "host", code: "host.start" });
		expect(readFileSync(join(dir, "2026-12-13.log"), "utf8")).toContain("host.start");
		expect(errors).toHaveBeenCalledWith("private-ai: the public copy of the app log could not be written\n");
		rmSync(outbox);
		mkdirSync(outbox);
	});
});
