import type { AddressInfo } from "node:net";
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { Lanes } from "../../src/core/lanes.ts";
import { callQueue, QueueRefused, type RetryOptions } from "../../src/models/queue-client.ts";
import { startLocalQueue } from "../../src/models/local-queue.ts";
import { chatReply, serveFakeOllama } from "../fakes/ollama-native.ts";

function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const probe = createServer().listen(0, "127.0.0.1", () => {
			const port = (probe.address() as AddressInfo).port;
			probe.close(() => resolve(port));
		});
	});
}

/** A clock and a sleep the test controls: each sleep moves the clock on by the sleep's length. */
function clockAndSleep(onSleep?: (count: number) => Promise<void> | void) {
	let now = 0;
	let sleeps = 0;
	const options = {
		now: () => now,
		sleep: async (ms: number) => {
			sleeps++;
			now += ms;
			await onSleep?.(sleeps);
		},
	};
	return { options, sleeps: () => sleeps };
}

const call = { url: "http://127.0.0.1:1", path: "/api/chat", klass: "background" as const, body: { model: "m" } };

describe("the client for outside callers", () => {
	it("sends its class in the header and returns the parsed reply", async () => {
		const seen: { headers: Headers; body: string }[] = [];
		const fetchStub = (async (_url: string, init?: RequestInit) => {
			seen.push({ headers: new Headers(init?.headers), body: String(init?.body) });
			return new Response(JSON.stringify({ ok: true }), { status: 200 });
		}) as typeof fetch;
		const { options } = clockAndSleep();
		const reply = await callQueue(call, { ...options, windowMs: 1000, intervalMs: 100, fetch: fetchStub });
		expect(reply).toEqual({ ok: true });
		expect(seen[0]?.headers.get("x-private-ai-class")).toBe("background");
		expect(seen[0]?.body).toBe('{"model":"m"}');
	});

	it("retries while the service is down or restarting, and succeeds once it is back", async () => {
		const attempts: string[] = [];
		const fetchStub = (async () => {
			attempts.push("try");
			if (attempts.length <= 2) throw new TypeError("fetch failed");
			if (attempts.length === 3) return new Response("", { status: 503 });
			return new Response(JSON.stringify({ back: true }), { status: 200 });
		}) as typeof fetch;
		const { options, sleeps } = clockAndSleep();
		expect(await callQueue(call, { ...options, windowMs: 10_000, intervalMs: 100, fetch: fetchStub })).toEqual({ back: true });
		expect(attempts).toHaveLength(4);
		expect(sleeps()).toBe(3);
	});

	it("gives up when the window is spent, with the last failure", async () => {
		const fetchStub = (async () => new Response("", { status: 503 })) as typeof fetch;
		const { options, sleeps } = clockAndSleep();
		await expect(callQueue(call, { ...options, windowMs: 350, intervalMs: 100, fetch: fetchStub })).rejects.toThrow("the queue answered 503");
		expect(sleeps()).toBe(3);
	});

	it("does not retry a refusal", async () => {
		let calls = 0;
		const fetchStub = (async () => {
			calls++;
			return new Response("", { status: 400 });
		}) as typeof fetch;
		const { options } = clockAndSleep();
		await expect(callQueue(call, { ...options, windowMs: 1000, intervalMs: 100, fetch: fetchStub })).rejects.toBeInstanceOf(QueueRefused);
		expect(calls).toBe(1);
	});

	it("gets through a real queue that starts only after the first attempts failed", async () => {
		const ollama = await serveFakeOllama(() => chatReply("pong"));
		const lanes = new Lanes({ local: 1, claude: 1 });
		const port = await freePort();
		let queue: { close(): Promise<void> } | undefined;
		const options: RetryOptions & { now: () => number; sleep: (ms: number) => Promise<void> } = {
			windowMs: 60_000,
			intervalMs: 100,
			now: () => Date.now(),
			sleep: async () => {
				if (queue === undefined) queue = await startLocalQueue({ lanes, upstream: ollama.url, port });
			},
		};
		const reply = (await callQueue(
			{ url: `http://127.0.0.1:${port}`, path: "/api/chat", klass: "coding", body: { model: "m" } },
			options,
		)) as { message: { content: string } };
		expect(reply.message.content).toBe("pong");
		await queue?.close();
		await ollama.close();
	});
});
