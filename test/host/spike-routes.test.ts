import { MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { openSpike, type Spike } from "../../src/host/durable.ts";
import { spikeRoute } from "../../src/host/spike-routes.ts";

const NOW = 1_000_000;

async function fixture(): Promise<Spike> {
	return openSpike(new MemoryStorage(), { now: () => NOW, setTimer: () => undefined });
}

function url(path: string): URL {
	return new URL(path, "http://127.0.0.1");
}

describe("spikeRoute", () => {
	it("makes a task that sleeps for the given seconds from now", async () => {
		const spike = await fixture();
		const reply = await spikeRoute(spike, "POST", url("/spike/sleep?seconds=5"), () => NOW);
		expect(reply.status).toBe(201);
		const task = reply.body.task as number;
		const status = await spike.status(task as never);
		expect(status?.state).not.toBe("terminal");
		expect(status?.outcome).toBeUndefined();
		await spike.close();
	});

	it("refuses a sleep without a whole number of seconds in range", async () => {
		const spike = await fixture();
		for (const path of ["/spike/sleep", "/spike/sleep?seconds=0", "/spike/sleep?seconds=2.5", "/spike/sleep?seconds=99999999"]) {
			expect((await spikeRoute(spike, "POST", url(path), () => NOW)).status).toBe(400);
		}
		await spike.close();
	});

	it("makes an asking task, and answers it once", async () => {
		const spike = await fixture();
		const made = await spikeRoute(spike, "POST", url("/spike/ask"), () => NOW);
		const task = made.body.task as number;
		const answered = await spikeRoute(spike, "POST", url(`/spike/answer?task=${task}&text=yes`), () => NOW);
		expect(answered.body).toEqual({ result: "delivered" });
		await spike.close();
	});

	it("refuses an answer without a task or text", async () => {
		const spike = await fixture();
		expect((await spikeRoute(spike, "POST", url("/spike/answer?text=yes"), () => NOW)).status).toBe(400);
		expect((await spikeRoute(spike, "POST", url("/spike/answer?task=1"), () => NOW)).status).toBe(400);
		expect((await spikeRoute(spike, "POST", url("/spike/answer?task=abc&text=y"), () => NOW)).status).toBe(400);
		await spike.close();
	});

	it("reports a task's status, and 404 for one that does not exist", async () => {
		const spike = await fixture();
		const made = await spikeRoute(spike, "POST", url("/spike/ask"), () => NOW);
		const status = await spikeRoute(spike, "GET", url(`/spike/status?task=${made.body.task}`), () => NOW);
		expect(status.body.state).not.toBe("terminal");
		expect(status.body.outcome).toBeUndefined();
		expect((await spikeRoute(spike, "GET", url("/spike/status?task=999999"), () => NOW)).status).toBe(404);
		expect((await spikeRoute(spike, "GET", url("/spike/status"), () => NOW)).status).toBe(400);
		await spike.close();
	});

	it("answers 404 to any other route, and to the wrong method", async () => {
		const spike = await fixture();
		expect((await spikeRoute(spike, "GET", url("/nothing"), () => NOW)).status).toBe(404);
		expect((await spikeRoute(spike, "GET", url("/spike/ask"), () => NOW)).status).toBe(404);
		await spike.close();
	});
});

describe("serveSpike", () => {
	it("answers over localhost, and 500 when the spike fails", async () => {
		const { serveSpike } = await import("../../src/host/spike-routes.ts");
		const spike = await fixture();
		const server = await serveSpike(spike, 0, () => NOW);
		try {
			const address = server.address();
			if (typeof address !== "object" || address === null) throw new Error("no port");
			const base = `http://127.0.0.1:${address.port}`;
			const made = await fetch(`${base}/spike/ask`, { method: "POST" });
			expect(made.status).toBe(201);
			expect((await fetch(`${base}/nothing`)).status).toBe(404);
			const broken = { ...spike, ask: () => Promise.reject(new Error("boom")) };
			const failing = await serveSpike(broken, 0, () => NOW);
			const failingAddress = failing.address();
			if (typeof failingAddress !== "object" || failingAddress === null) throw new Error("no port");
			const failed = await fetch(`http://127.0.0.1:${failingAddress.port}/spike/ask`, { method: "POST" });
			expect(failed.status).toBe(500);
			failing.close();
		} finally {
			server.close();
			await spike.close();
		}
	});
});
