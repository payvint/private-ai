import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { devFolders, devLocalClient, fakeLocalClient, queuedLocalClient, queueUrl } from "../../src/host/dev.ts";

const REPO = "/work/private-ai";
let server: Server;
let url: string;
const headers: Array<string | undefined> = [];

beforeAll(async () => {
	server = createServer((request, response) => {
		headers.push(request.headers["x-private-ai-class"] as string | undefined);
		request.resume();
		request.on("end", () => {
			response.writeHead(200, { "content-type": "application/json" });
			response.end(JSON.stringify({ message: { content: "pong" }, prompt_eval_count: 1, eval_count: 1, done_reason: "stop" }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
	const address = server.address();
	url = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}`;
});

afterAll(() => {
	server.close();
});

describe("the dev copy's folders", () => {
	it("keeps its data under the repo's dev folder by default", () => {
		expect(devFolders(REPO, {})).toEqual({
			root: join(REPO, CONFIG.dev.folder, CONFIG.dev.privateFolder),
			outbox: join(REPO, CONFIG.dev.folder, CONFIG.dev.outboxFolder),
		});
	});

	it("takes its folders from the environment only when they sit under the repo", () => {
		const root = join(REPO, "elsewhere", "private");
		expect(devFolders(REPO, { PRIVATE_AI_ROOT: root }).root).toBe(root);
		expect(() => devFolders(REPO, { PRIVATE_AI_ROOT: "/Users/someone/PrivateAI" })).toThrow(/under the repo/);
		expect(() => devFolders(REPO, { PRIVATE_AI_OUTBOX: join(REPO, "..", "outside") })).toThrow(/under the repo/);
		expect(() => devFolders(REPO, { PRIVATE_AI_ROOT: REPO })).toThrow(/under the repo/);
	});

	it("points at the service's queue on this Mac, from config.json", () => {
		expect(queueUrl()).toBe(`http://127.0.0.1:${CONFIG.network.localQueuePort}`);
	});
});

describe("the dev copy's local model calls", () => {
	const chat = { model: "m", items: [{ label: "q", part: "content" as const, text: "ping" }] };

	it("sends the call to the queue with the dev copy's class, so the queue puts it in that lane", async () => {
		headers.length = 0;
		const client = queuedLocalClient(url, 100, "coding");
		const reply = await client(chat);
		expect(reply.text).toBe("pong");
		expect(headers).toEqual(["coding"]);
	});

	it("answers with the fixed reply when config.json says fake, and with the queue otherwise", async () => {
		const fake = fakeLocalClient("ok");
		expect((await fake(chat)).text).toBe("ok");
		expect(typeof devLocalClient("fake")).toBe("function");
		expect(typeof devLocalClient("queue")).toBe("function");
	});
});
