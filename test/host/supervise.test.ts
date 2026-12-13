import { realpathSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Child, supervise } from "../../src/host/supervise.ts";

class FakeChild implements Child {
	readonly killed: string[] = [];
	private listeners: Array<() => void> = [];
	kill(signal: "SIGTERM"): void {
		this.killed.push(signal);
	}
	on(_event: "exit", listener: () => void): void {
		this.listeners.push(listener);
	}
	exit(): void {
		for (const listener of this.listeners) listener();
	}
}

describe("supervise", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	function fixture(initial: string | undefined) {
		const link = { target: initial };
		const spawned: Array<{ command: string[]; child: FakeChild }> = [];
		const options = {
			link: "/rel/current",
			command: (release: string) => ["python3", `${release}/server.py`],
			spawn: (command: string[]) => {
				const child = new FakeChild();
				spawned.push({ command, child });
				return child;
			},
			readTarget: () => link.target,
			pollMs: 100,
			restartMs: 50,
		};
		return { link, spawned, options };
	}

	it("starts the release the link points at", () => {
		const { spawned, options } = fixture("/rel/v1");
		const running = supervise(options);
		expect(spawned.map((item) => item.command)).toEqual([["python3", "/rel/v1/server.py"]]);
		running.stop();
	});

	it("starts nothing while the link is missing, and starts once it appears", () => {
		const { link, spawned, options } = fixture(undefined);
		const running = supervise(options);
		expect(spawned).toHaveLength(0);
		link.target = "/rel/v1";
		vi.advanceTimersByTime(100);
		expect(spawned.map((item) => item.command[1])).toEqual(["/rel/v1/server.py"]);
		running.stop();
	});

	it("stops the old release and starts the new one when the link moves", () => {
		const { link, spawned, options } = fixture("/rel/v1");
		const running = supervise(options);
		link.target = "/rel/v2";
		vi.advanceTimersByTime(100);
		expect(spawned[0]?.child.killed).toEqual(["SIGTERM"]);
		expect(spawned.map((item) => item.command[1])).toEqual(["/rel/v1/server.py", "/rel/v2/server.py"]);
		running.stop();
	});

	it("does nothing when the link is missing again after it moved", () => {
		const { link, spawned, options } = fixture("/rel/v1");
		const running = supervise(options);
		link.target = undefined;
		vi.advanceTimersByTime(100);
		expect(spawned).toHaveLength(1);
		running.stop();
	});

	it("starts the child again after it exits on its own", () => {
		const { spawned, options } = fixture("/rel/v1");
		const running = supervise(options);
		spawned[0]?.child.exit();
		vi.advanceTimersByTime(50);
		expect(spawned).toHaveLength(2);
		running.stop();
	});

	it("ignores an exit of a child it already replaced", () => {
		const { link, spawned, options } = fixture("/rel/v1");
		const running = supervise(options);
		link.target = "/rel/v2";
		vi.advanceTimersByTime(100);
		spawned[0]?.child.exit();
		vi.advanceTimersByTime(50);
		expect(spawned).toHaveLength(2);
		running.stop();
	});

	it("stops the child, and starts nothing more, when stopped", () => {
		const { spawned, options } = fixture("/rel/v1");
		const running = supervise(options);
		running.stop();
		expect(spawned[0]?.child.killed).toEqual(["SIGTERM"]);
		spawned[0]?.child.exit();
		vi.advanceTimersByTime(500);
		expect(spawned).toHaveLength(1);
	});
});

describe("realTarget", () => {
	it("resolves a link to its folder, and is undefined while the link is missing", async () => {
		const { mkdirSync, mkdtempSync, rmSync, symlinkSync } = await import("node:fs");
		const { tmpdir } = await import("node:os");
		const { join } = await import("node:path");
		const { realTarget } = await import("../../src/host/supervise.ts");
		const folder = mkdtempSync(join(tmpdir(), "private-ai-link-"));
		try {
			mkdirSync(join(folder, "r1"));
			symlinkSync(join(folder, "r1"), join(folder, "current"));
			expect(realTarget(join(folder, "current"))).toBe(realpathSync(join(folder, "r1")));
			expect(realTarget(join(folder, "missing"))).toBeUndefined();
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
