import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import type { AppEvent, AppLog } from "../../src/log/app-log.ts";
import { buildStatus, codeOf, ErrorRing, readStatus, recordingLog, releaseLine, writeStatus } from "../../src/host/status.ts";

let folder: string;
const NOW = new Date("2026-12-14T10:00:00Z");

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "private-ai-status-"));
});

afterEach(() => {
	rmSync(folder, { recursive: true, force: true });
});

function status(overrides: Partial<ReturnType<typeof buildStatus>> = {}): ReturnType<typeof buildStatus> {
	return {
		written: NOW.toISOString(),
		release: "20261214000000-0.1.0",
		version: "0.1.0",
		startedAt: "2026-12-14T09:00:00.000Z",
		uptimeSeconds: 3600,
		lanes: { local: { waiting: 0, running: 0 }, claude: { waiting: 1, running: 0 } },
		mode: "claude",
		errors: [],
		...overrides,
	};
}

describe("error codes", () => {
	it("keeps a code that looks like a code, and shows anything else as unknown", () => {
		expect(codeOf("lane.timeout")).toBe("lane.timeout");
		expect(codeOf("Has Spaces and a/slash")).toBe("unknown");
		expect(codeOf(undefined)).toBe("unknown");
		expect(codeOf("x".repeat(70))).toBe("unknown");
	});

	it("keeps only the newest errors, up to the number in config.json", () => {
		const ring = new ErrorRing(2);
		ring.add("a.one", "t1");
		ring.add("a.two", "t2");
		ring.add("a.three", "t3");
		expect(ring.list()).toEqual([
			{ at: "t2", code: "a.two" },
			{ at: "t3", code: "a.three" },
		]);
	});

	it("keeps the default number from config.json when none is given", () => {
		const ring = new ErrorRing();
		for (let i = 0; i < CONFIG.service.errorsKept + 3; i++) ring.add("a.code", `t${i}`);
		expect(ring.list()).toHaveLength(CONFIG.service.errorsKept);
	});
});

describe("the app log that feeds the status", () => {
	it("passes every event on, and records the code of each error", () => {
		const written: AppEvent[] = [];
		const log: AppLog = { write: (event) => written.push(event) };
		const ring = new ErrorRing();
		const wrapped = recordingLog(log, ring, () => NOW);
		wrapped.write({ level: "info", component: "host", code: "started" });
		wrapped.write({ level: "error", component: "host", code: "host.watch", error: new Error("secret text") });
		wrapped.write({ level: "error", component: "host" });
		expect(written).toHaveLength(3);
		expect(ring.list()).toEqual([
			{ at: NOW.toISOString(), code: "host.watch" },
			{ at: NOW.toISOString(), code: "unknown" },
		]);
	});
});

describe("building and writing the status", () => {
	it("reports paused when the flag is set, and claude otherwise, with uptime in whole seconds", () => {
		const input = {
			release: "20261214000000-0.1.0",
			version: "0.1.0",
			startedAt: new Date("2026-12-14T09:59:40.500Z"),
			now: NOW,
			lanes: { local: { waiting: 0, running: 0 }, claude: { waiting: 0, running: 0 } },
			errors: [],
		};
		expect(buildStatus({ ...input, paused: false })).toMatchObject({ mode: "claude", uptimeSeconds: 19 });
		expect(buildStatus({ ...input, paused: true })).toMatchObject({ mode: "paused" });
		expect(buildStatus({ ...input, startedAt: new Date("2026-12-15T00:00:00Z"), paused: false }).uptimeSeconds).toBe(0);
	});

	it("records the release the service runs, so the status can name it", () => {
		const built = buildStatus({
			release: "20261214000000-0.1.0",
			version: "0.1.0",
			startedAt: NOW,
			now: NOW,
			lanes: { local: { waiting: 0, running: 0 }, claude: { waiting: 0, running: 0 } },
			paused: false,
			errors: [],
		});
		expect(built.release).toBe("20261214000000-0.1.0");
	});

	it("writes the status to the outbox as one public item, readable by npm run status", () => {
		const outbox = join(folder, "outbox");
		mkdirSync(outbox);
		writeStatus(outbox, status());
		const read = readStatus(join(outbox, CONFIG.service.statusFile), NOW);
		expect(read).toMatchObject({ state: "ok", ageSeconds: 0 });
		expect(statSync(join(outbox, CONFIG.service.statusFile)).mode & 0o777).toBe(0o644);
	});
});

describe("reading the status", () => {
	it("says missing when there is no file", () => {
		expect(readStatus(join(folder, "status.json"), NOW)).toEqual({ state: "missing" });
	});

	it("says unreadable for a half-written file or one of another shape", () => {
		const path = join(folder, "status.json");
		writeFileSync(path, '[{"written": "2026-12-14T10:00');
		expect(readStatus(path, NOW)).toEqual({ state: "unreadable" });
		writeFileSync(path, '[{"nothing": true}]');
		expect(readStatus(path, NOW)).toEqual({ state: "unreadable" });
		writeFileSync(path, '{"not": "a list"}');
		expect(readStatus(path, NOW)).toEqual({ state: "unreadable" });
		writeFileSync(path, "[]");
		expect(readStatus(path, NOW)).toEqual({ state: "unreadable" });
	});

	it("says stale when the file is older than the setting in config.json", () => {
		const path = join(folder, "status.json");
		const old = new Date(NOW.getTime() - (CONFIG.service.statusStaleSeconds + 5) * 1000);
		writeFileSync(path, JSON.stringify([status({ written: old.toISOString() })]));
		const read = readStatus(path, NOW);
		expect(read.state).toBe("stale");
		expect(read.state === "stale" ? read.ageSeconds : 0).toBe(CONFIG.service.statusStaleSeconds + 5);
	});

	it("never reports a negative age for a file written in the future", () => {
		const path = join(folder, "status.json");
		writeFileSync(path, JSON.stringify([status({ written: new Date(NOW.getTime() + 60_000).toISOString() })]));
		expect(readStatus(path, NOW)).toMatchObject({ state: "ok", ageSeconds: 0 });
	});

	it("reads a status written before the release was recorded, and says the release is not recorded", () => {
		const path = join(folder, "status.json");
		writeFileSync(path, JSON.stringify([status({ release: undefined })]));
		const read = readStatus(path, NOW);
		expect(read.state).toBe("ok");
		expect(read.state === "ok" ? releaseLine(read.status) : "").toMatch(/^release not recorded/);
	});
});

describe("the release line", () => {
	it("shows the release the status was written by", () => {
		expect(releaseLine(status())).toBe("release 20261214000000-0.1.0");
	});
});
