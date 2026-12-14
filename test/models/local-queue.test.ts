import type { AddressInfo } from "node:net";
import { createServer } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Lanes } from "../../src/core/lanes.ts";
import { classOf, CLASS_HEADER, startLocalQueue, type RunningQueue } from "../../src/models/local-queue.ts";
import { chatReply, type FakeOllama, serveFakeOllama } from "../fakes/ollama-native.ts";

/** A port that nothing listens on, found by asking the system for one and letting it go. */
function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const probe = createServer().listen(0, "127.0.0.1", () => {
			const port = (probe.address() as AddressInfo).port;
			probe.close(() => resolve(port));
		});
	});
}

async function settle(): Promise<void> {
	for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
}

describe("the class a caller asks for", () => {
	it("reads the header, and treats a missing or unknown class as coding", () => {
		expect(classOf("answer")).toBe("answer");
		expect(classOf(["background", "answer"])).toBe("background");
		expect(classOf(undefined)).toBe("coding");
		expect(classOf("nightly")).toBe("coding");
	});
});

describe("the localhost queue", () => {
	let ollama: FakeOllama;
	let queue: RunningQueue;
	let lanes: Lanes;

	beforeEach(async () => {
		ollama = await serveFakeOllama(() => chatReply("pong"));
		lanes = new Lanes({ local: 1, claude: 1 });
		queue = await startLocalQueue({ lanes, upstream: ollama.url, port: await freePort() });
	});
	afterEach(async () => {
		await queue.close();
		await ollama.close();
	});

	const post = (path: string, headers: Record<string, string> = {}, body = '{"model":"m"}', signal?: AbortSignal) =>
		fetch(`${queue.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body, signal });

	it("forwards an inference call to ollama and returns its reply", async () => {
		const res = await post("/api/chat", { [CLASS_HEADER]: "answer" });
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ message: { content: "pong" } });
		expect(ollama.requests.map((request) => request.path)).toEqual(["/api/chat"]);
	});

	it("passes the OpenAI-style path through too", async () => {
		const res = await post("/v1/chat/completions");
		expect(res.status).toBe(200);
		expect(ollama.requests[0]?.path).toBe("/v1/chat/completions");
	});

	it("refuses any other path without using the local lane, so a pull never blocks an answer", async () => {
		for (const path of ["/api/pull", "/api/delete", "/api/create", "/api/tags"]) {
			expect((await post(path)).status).toBe(404);
		}
		expect((await fetch(`${queue.url}/api/chat`)).status).toBe(404);
		expect(ollama.requests).toHaveLength(0);
		expect(lanes.status("local")).toEqual({ waiting: 0, running: 0 });
	});

	it("streams a reply through as ollama writes it", async () => {
		const streamed = await serveFakeOllama(() => ({ chunks: ['{"message":', '{"content":"hi"}}\n'] }));
		const streamingQueue = await startLocalQueue({ lanes, upstream: streamed.url, port: await freePort() });
		const res = await fetch(`${streamingQueue.url}/api/chat`, { method: "POST", body: "{}" });
		expect(await res.text()).toBe('{"message":{"content":"hi"}}\n');
		await streamingQueue.close();
		await streamed.close();
	});

	it("passes the caller's JSON content type on to ollama and returns ollama's status", async () => {
		const failing = await serveFakeOllama(() => ({ status: 400, json: { error: "bad" } }));
		const failingQueue = await startLocalQueue({ lanes, upstream: failing.url, port: await freePort() });
		const res = await fetch(`${failingQueue.url}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
		expect(res.status).toBe(400);
		expect(failing.requests[0]?.headers["content-type"]).toBe("application/json");
		await failingQueue.close();
		await failing.close();
	});

	it("never reaches ollama for a caller that left while its request waited for the lane", async () => {
		let releaseFirst: () => void = () => undefined;
		const held = await serveFakeOllama(async () => {
			await new Promise<void>((resolve) => {
				releaseFirst = resolve;
			});
			return chatReply("first");
		});
		const heldQueue = await startLocalQueue({ lanes, upstream: held.url, port: await freePort() });
		const first = fetch(`${heldQueue.url}/api/chat`, { method: "POST", body: '{"n":1}' });
		await settle();
		const controller = new AbortController();
		const second = fetch(`${heldQueue.url}/api/chat`, { method: "POST", body: '{"n":2}', signal: controller.signal }).catch(() => "gone");
		await settle();
		expect(lanes.status("local").waiting).toBe(1);
		controller.abort();
		await settle();
		releaseFirst();
		expect((await first).status).toBe(200);
		expect(await second).toBe("gone");
		await settle();
		expect(held.requests.map((request) => request.body)).toEqual(['{"n":1}']);
		await heldQueue.close();
		await held.close();
	});

	it("refuses to start in front of an ollama that is not on this Mac", () => {
		expect(() => startLocalQueue({ lanes, upstream: "http://10.0.0.5:11434", port: 1 })).toThrow("the local model must answer from this Mac");
	});
});
