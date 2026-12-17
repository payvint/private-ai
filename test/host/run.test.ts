import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import type { AddressInfo } from "node:net";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { switchCurrent } from "../../src/host/release.ts";
import { type HostOptions, type HostPaths, startHost } from "../../src/host/run.ts";
import { openDatabase } from "../../src/store/database.ts";
import { privateFolder } from "../../src/store/files.ts";
import { modeOf, scratchFolder } from "../helpers.ts";

const RELEASE = "20261214000000-0.1.0";
const OTHER = "20261215000000-0.1.0";

let scratch: { path: string; remove: () => void };
let live: string;
let releases: string;
let outbox: string;
let paths: HostPaths;

beforeEach(() => {
	scratch = scratchFolder("private-ai-run-");
	live = join(scratch.path, "live");
	releases = join(live, CONFIG.folders.releases);
	mkdirSync(join(releases, RELEASE), { recursive: true });
	switchCurrent(releases, RELEASE);
	const data = join(scratch.path, "PrivateAI", "data");
	privateFolder(join(data, CONFIG.folders.logs));
	outbox = join(live, CONFIG.folders.outbox);
	mkdirSync(outbox, { recursive: true });
	paths = {
		live,
		database: join(data, CONFIG.files.database),
		tasks: join(data, CONFIG.files.tasks),
		backups: join(data, CONFIG.folders.backups),
		logs: join(data, CONFIG.folders.logs),
		adopted: join(data, CONFIG.files.adopted),
		outbox,
		agent: join(data, CONFIG.folders.agent),
		tmp: join(scratch.path, "PrivateAI", "tmp"),
	};
});

afterEach(() => {
	scratch.remove();
});

function options(overrides: Partial<HostOptions> = {}): HostOptions {
	return {
		paths,
		release: RELEASE,
		version: "0.1.0",
		model: { id: "fake-local-model", baseUrl: "http://127.0.0.1:9", contextWindow: 16_000, compactAt: 12_000 },
		queuePort: 0,
		pollMs: 20,
		statusMs: 60_000,
		drainTimeoutMs: 500,
		keepDays: 30,
		now: () => new Date(),
		...overrides,
	};
}

function statusFile(): string {
	return join(outbox, CONFIG.service.statusFile);
}

function statusMode(): string {
	const [entry] = JSON.parse(readFileSync(statusFile(), "utf8")) as Array<{ mode: string }>;
	return entry?.mode ?? "";
}

function logText(): string {
	return readdirSync(paths.logs)
		.map((name) => readFileSync(join(paths.logs, name), "utf8"))
		.join("");
}

async function until(condition: () => boolean): Promise<void> {
	const deadline = Date.now() + 3000;
	while (!condition()) {
		if (Date.now() > deadline) throw new Error("the condition did not come true in time");
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
}

describe("the service's run", () => {
	it("adopts its release, writes the status, and drains and stops when asked", async () => {
		const running = await startHost(options());
		expect(existsSync(paths.adopted)).toBe(true);
		expect(existsSync(paths.database)).toBe(true);
		expect(modeOf(paths.tmp)).toBe(0o700);
		expect(statusMode()).toBe("claude");
		running.stop();
		await expect(running.stopped).resolves.toBe("requested");
		expect(logText()).toContain('"code":"requested"');
	});

	it("stops with the reason 'release' when current points at another release", async () => {
		const running = await startHost(options());
		mkdirSync(join(releases, OTHER));
		switchCurrent(releases, OTHER);
		await expect(running.stopped).resolves.toBe("release");
	});

	it("pauses intake while the flag is set, shows the pause in the status, and resumes when it is removed", async () => {
		const flag = join(live, CONFIG.files.paused);
		writeFileSync(flag, "paused\n");
		const calls: string[] = [];
		const intake = async () => ({
			pause: () => calls.push("pause"),
			resume: () => calls.push("resume"),
			stop: async () => {
				calls.push("stop");
			},
		});
		const running = await startHost(options({ intake }));
		expect(calls).toEqual(["pause"]);
		expect(statusMode()).toBe("paused");
		rmSync(flag);
		await until(() => calls.includes("resume"));
		running.stop();
		await running.stopped;
	});

	it("refuses to start a model that is not on this Mac, and logs the start's code", async () => {
		const bad = options({ model: { id: "m", baseUrl: "http://example.com:11434", contextWindow: 16_000, compactAt: 12_000 } });
		await expect(startHost(bad)).rejects.toThrow();
		expect(logText()).toContain('"code":"host.start"');
	});

	it("logs a status that cannot be written, and keeps running", async () => {
		const running = await startHost(options({ statusMs: 10 }));
		rmSync(outbox, { recursive: true, force: true });
		writeFileSync(outbox, "a file is not an outbox\n");
		await until(() => logText().includes('"code":"status.write"'));
		rmSync(outbox, { force: true });
		running.stop();
		await expect(running.stopped).resolves.toBe("requested");
	});

	it("pauses when the flag appears while it runs", async () => {
		const calls: string[] = [];
		const running = await startHost(
			options({
				intake: async () => ({ pause: () => calls.push("pause"), resume: () => calls.push("resume"), stop: async () => {} }),
			}),
		);
		expect(calls).toEqual([]);
		writeFileSync(join(live, CONFIG.files.paused), "paused\n");
		await until(() => calls.includes("pause"));
		running.stop();
		await running.stopped;
	});

	it("ignores a second stop request, so the first reason stands", async () => {
		const running = await startHost(options());
		running.stop();
		running.stop("signal");
		await expect(running.stopped).resolves.toBe("requested");
	});

	it("stops by signal, drains, and closes", async () => {
		const running = await startHost(options());
		process.emit("SIGTERM");
		await expect(running.stopped).resolves.toBe("signal");
		expect(logText()).toContain('"code":"signal"');
	});

	it("waits a bounded time for work still in a lane, then closes at the drain timeout", async () => {
		const upstream = createServer((request, response) => {
			request.resume();
			setTimeout(() => {
				response.writeHead(200, { "content-type": "application/json" });
				response.end(JSON.stringify({ message: { content: "late" }, done_reason: "stop" }));
			}, 400);
		});
		await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
		const { port } = upstream.address() as AddressInfo;
		const running = await startHost(
			options({
				model: { id: "fake-local-model", baseUrl: `http://127.0.0.1:${port}`, contextWindow: 16_000, compactAt: 12_000 },
				drainTimeoutMs: 50,
			}),
		);
		const pending = fetch(`${running.queueUrl}/api/chat`, {
			method: "POST",
			headers: { "content-type": "application/json", "x-private-ai-class": "coding" },
			body: JSON.stringify({ model: "fake-local-model", messages: [] }),
		}).then(
			() => undefined,
			() => undefined,
		);
		await new Promise((resolve) => setTimeout(resolve, 100));
		running.stop();
		await expect(running.stopped).resolves.toBe("requested");
		expect(logText()).toContain('"code":"drain.timeout"');
		await pending;
		upstream.close();
		upstream.closeAllConnections();
	});

	it("hands the intake the open database and runtime, and waits for its stop before it stops", async () => {
		const calls: string[] = [];
		let seen: { db: boolean; runtime: boolean } | undefined;
		const running = await startHost(
			options({
				intake: async (context) => {
					seen = { db: typeof context.db.prepare === "function", runtime: typeof context.runtime.start === "function" };
					return {
						pause: () => {},
						resume: () => {},
						stop: async () => {
							await new Promise((resolve) => setTimeout(resolve, 50));
							calls.push("stop");
						},
					};
				},
			}),
		);
		expect(seen).toEqual({ db: true, runtime: true });
		running.stop();
		await expect(running.stopped).resolves.toBe("requested");
		expect(calls).toEqual(["stop"]);
	});

	it("logs a failing intake stop and still stops", async () => {
		const running = await startHost(
			options({
				intake: async () => ({
					pause: () => {},
					resume: () => {},
					stop: async () => {
						throw new Error("the poller would not stop");
					},
				}),
			}),
		);
		running.stop();
		await expect(running.stopped).resolves.toBe("requested");
		expect(logText()).toContain('"code":"intake.stop"');
	});

	it("refuses a database newer than this release, and changes nothing in it", async () => {
		openDatabase(paths.database).close();
		const raw = new DatabaseSync(paths.database);
		raw.exec("PRAGMA user_version = 999");
		raw.close();
		await expect(startHost(options())).rejects.toThrow(/newer than this code/);
		const after = new DatabaseSync(paths.database);
		const version = after.prepare("PRAGMA user_version").get() as { user_version: number };
		after.close();
		expect(version.user_version).toBe(999);
		expect(logText()).toContain('"code":"host.start"');
	});

	it("an intake that does not stop within the drain timeout is logged, and the host still stops", async () => {
		const running = await startHost(
			options({
				drainTimeoutMs: 20,
				intake: async () => ({
					pause: () => {},
					resume: () => {},
					stop: () => new Promise<void>(() => {}),
				}),
			}),
		);
		running.stop();
		await expect(running.stopped).resolves.toBe("requested");
		expect(logText()).toContain('"code":"intake.timeout"');
	});
});
