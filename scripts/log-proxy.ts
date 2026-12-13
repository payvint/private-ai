/**
 * The spike's logging proxy (ticket 02). It forwards each request to Anthropic's API unchanged, and writes the request and
 * its response to .spike/requests.jsonl, without the login headers (spike/redact.ts). Claude Code reaches it through
 * ANTHROPIC_BASE_URL. Ticket 06 makes it the gateway's proxy (ADR 10).
 */
import { appendFileSync, chmodSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { type HeaderMap, type LogRecord, redactHeaders } from "./spike/redact.ts";
import { ensureSpikeDirs, REQUEST_LOG } from "./spike/shared.ts";
import { CONFIG } from "../src/config.ts";

const UPSTREAM = CONFIG.spike.proxyUpstreamHost;
/** Headers that belong to one connection, not to the request: never forwarded. */
const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "upgrade"]);

export interface RunningProxy {
	url: string;
	close(): Promise<void>;
}

function write(record: LogRecord): void {
	appendFileSync(REQUEST_LOG, `${JSON.stringify(record)}\n`, { mode: 0o600 });
	chmodSync(REQUEST_LOG, 0o600);
}

function withoutHopByHop(headers: HeaderMap): Record<string, string | string[]> {
	const kept: Record<string, string | string[]> = {};
	for (const [name, value] of Object.entries(headers)) {
		if (value !== undefined && !HOP_BY_HOP.has(name.toLowerCase())) kept[name] = value;
	}
	return kept;
}

function readAll(req: IncomingMessage): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", () => resolve(Buffer.concat(chunks)));
		req.on("error", reject);
	});
}

async function forward(req: IncomingMessage, res: ServerResponse): Promise<void> {
	const body = await readAll(req);
	const time = new Date().toISOString();
	write({ time, kind: "request", method: req.method, url: req.url, headers: redactHeaders(req.headers), body: body.toString("utf8") });
	const headers = { ...withoutHopByHop(req.headers), host: UPSTREAM, "content-length": String(body.length), "accept-encoding": "identity" };
	const upstream = httpsRequest({ hostname: UPSTREAM, port: CONFIG.spike.proxyUpstreamPort, method: req.method, path: req.url, headers }, (response) => {
		const chunks: Buffer[] = [];
		res.writeHead(response.statusCode ?? 502, withoutHopByHop(response.headers));
		response.on("data", (chunk: Buffer) => {
			chunks.push(chunk);
			res.write(chunk);
		});
		response.on("end", () => {
			res.end();
			write({ time, kind: "response", status: response.statusCode, headers: redactHeaders(response.headers), body: Buffer.concat(chunks).toString("utf8") });
		});
	});
	upstream.on("error", () => {
		if (!res.headersSent) res.writeHead(502);
		res.end();
	});
	upstream.end(body);
}

/** Starts the proxy on a free port of this machine only, and returns its address and a way to stop it. */
export function startProxy(): Promise<RunningProxy> {
	ensureSpikeDirs();
	const server: Server = createServer((req, res) => {
		forward(req, res).catch(() => {
			if (!res.headersSent) res.writeHead(500);
			res.end();
		});
	});
	return new Promise((resolve) => {
		server.listen(0, CONFIG.network.host, () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			resolve({
				url: `http://${CONFIG.network.host}:${port}`,
				close: () =>
					new Promise((done) => {
						server.close(() => done());
						server.closeAllConnections();
					}),
			});
		});
	});
}
