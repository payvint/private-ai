import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ProxyRecord, type RunningProxy, startRecordingProxy } from "../../src/models/proxy.ts";

/** A plain-http upstream on this Mac that answers and checks what it was sent. */
function upstreamServer(seen: { headers: IncomingMessage["headers"]; body: string }[]): Promise<{ server: Server; port: number }> {
	const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", () => {
			seen.push({ headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
			res.writeHead(200, { "content-type": "application/json", connection: "close" });
			res.end('{"answer":"ok"}');
		});
	});
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, port: (server.address() as AddressInfo).port })));
}

describe("the recording proxy", () => {
	let upstream: { server: Server; port: number } | undefined;
	let proxy: RunningProxy | undefined;
	let seen: { headers: IncomingMessage["headers"]; body: string }[];

	beforeEach(() => {
		seen = [];
	});
	afterEach(async () => {
		await proxy?.close();
		await new Promise<void>((done) => (upstream ? upstream.server.close(() => done()) : done()));
		upstream = undefined;
		proxy = undefined;
	});

	it("forwards the request and returns the reply, and records both without the login headers", async () => {
		upstream = await upstreamServer(seen);
		const records: ProxyRecord[] = [];
		proxy = await startRecordingProxy({ upstreamHost: "127.0.0.1", upstreamPort: upstream.port, secure: false, record: (r) => records.push(r) });
		const res = await fetch(`${proxy.url}/v1/messages`, {
			method: "POST",
			headers: { "content-type": "application/json", authorization: "Bearer login-token", "x-api-key": "key-value" },
			body: '{"prompt":"synthetic"}',
		});
		expect(await res.text()).toBe('{"answer":"ok"}');
		expect(seen[0]?.body).toBe('{"prompt":"synthetic"}');
		expect(seen[0]?.headers.authorization).toBe("Bearer login-token");
		const everything = JSON.stringify(records);
		expect(everything).toContain("synthetic");
		expect(everything).not.toContain("login-token");
		expect(everything).not.toContain("key-value");
		expect(records.map((record) => record.kind)).toEqual(["request", "response"]);
		expect(records[1]?.status).toBe(200);
	});

	it("answers 502 when the upstream is not there, and records the request only", async () => {
		const records: ProxyRecord[] = [];
		proxy = await startRecordingProxy({ upstreamHost: "127.0.0.1", upstreamPort: 9, secure: false, record: (r) => records.push(r) });
		const res = await fetch(`${proxy.url}/v1/messages`, { method: "POST", body: "{}" });
		expect(res.status).toBe(502);
		expect(records.map((record) => record.kind)).toEqual(["request"]);
	});

	it("listens on this Mac only", async () => {
		proxy = await startRecordingProxy({ upstreamHost: "127.0.0.1", upstreamPort: 9, secure: false, record: () => undefined });
		expect(proxy.url.startsWith("http://127.0.0.1:")).toBe(true);
	});
});
