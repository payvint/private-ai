import { describe, expect, it, vi } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { Lanes } from "../../src/core/lanes.ts";
import { gatewayInLanes, productionLanes, startProductionQueue } from "../../src/models/queue-wire.ts";

const started: unknown[] = [];

vi.mock("../../src/models/local-queue.ts", () => ({
	startLocalQueue: (options: unknown) => {
		started.push(options);
		return Promise.resolve({ url: "http://127.0.0.1:1", close: () => Promise.resolve() });
	},
}));

describe("the production lanes and queue", () => {
	it("builds both lanes idle", () => {
		const lanes = productionLanes();
		expect(lanes.status("local")).toEqual({ waiting: 0, running: 0 });
		expect(lanes.status("claude")).toEqual({ waiting: 0, running: 0 });
	});

	it("sends the gateway's steps through the lanes, so a local step waits behind a running one", async () => {
		const lanes = new Lanes({ local: 1, claude: 1 });
		const wired = gatewayInLanes({ tag: "gateway" } as unknown as Parameters<typeof gatewayInLanes>[0], lanes);
		let release: () => void = () => undefined;
		const running = lanes.run(
			"local",
			"answer",
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		);
		const step = wired.inLane("local", "answer", async () => "step", false);
		await new Promise((resolve) => setImmediate(resolve));
		expect(lanes.status("local")).toEqual({ waiting: 1, running: 1 });
		release();
		await running;
		expect(await step).toBe("step");
	});

	it("passes the owning task through to the lanes, so they can say which task waits", async () => {
		const clock = 500;
		const lanes = new Lanes({ local: 1, claude: 1 }, () => clock);
		const wired = gatewayInLanes({ tag: "gateway" } as unknown as Parameters<typeof gatewayInLanes>[0], lanes);
		let release: () => void = () => undefined;
		const running = lanes.run("local", "answer", () => new Promise<void>((resolve) => { release = resolve; }));
		const step = wired.inLane("local", "answer", async () => "step", false, "9");
		await new Promise((resolve) => setImmediate(resolve));
		expect(lanes.queuedSince("9")).toBe(500);
		release();
		await running;
		expect(await step).toBe("step");
	});

	it("starts the queue on the configured port, in front of the same lanes", async () => {
		const lanes = productionLanes();
		const queue = await startProductionQueue(lanes);
		await queue.close();
		expect(started[0]).toMatchObject({ lanes, port: CONFIG.network.localQueuePort });
	});
});
