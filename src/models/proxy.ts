/**
 * The logging proxy (ADR 10; moved here from the spike): it forwards each request to Anthropic's API unchanged and hands
 * the request and its response to `record`, without the login headers (privacy/headers.ts). Claude Code reaches it
 * through ANTHROPIC_BASE_URL. It listens on this Mac only, on a port the system picks.
 */
import {
	type ClientRequest,
	createServer,
	type IncomingHttpHeaders,
	type IncomingMessage,
	request as httpRequest,
	type RequestOptions,
	type Server,
	type ServerResponse,
} from "node:http";
import { request as secureRequest } from "node:https";
import { LOOPBACK } from "../config.ts";
import { redactHeaders } from "../privacy/headers.ts";

export interface ProxyRecord {
	time: string;
	kind: "request" | "response";
	method?: string;
	url?: string;
	status?: number;
	headers: Record<string, string | string[]>;
	body: string;
}

export interface ProxyOptions {
	upstreamHost: string;
	upstreamPort: number;
	/** True for https upstreams (Anthropic's API). The tests use plain http on this Mac. */
	secure: boolean;
	record: (record: ProxyRecord) => void;
}

export interface RunningProxy {
	url: string;
	close(): Promise<void>;
}

/** Headers that belong to one connection, not to the request: never forwarded. */
const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "upgrade"]);

type Transport = (options: RequestOptions, callback: (response: IncomingMessage) => void) => ClientRequest;

function withoutHopByHop(headers: IncomingHttpHeaders): Record<string, string | string[]> {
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

/** Forwards one request, and records it and its response. A failed upstream answers 502 and records nothing more. */
async function forward(options: ProxyOptions, transport: Transport, req: IncomingMessage, res: ServerResponse): Promise<void> {
	const body = await readAll(req);
	const time = new Date().toISOString();
	const url = req.url ?? "/";
	options.record({ time, kind: "request", method: req.method, url, headers: redactHeaders(req.headers), body: body.toString("utf8") });
	const headers = {
		...withoutHopByHop(req.headers),
		host: options.upstreamHost,
		"content-length": String(body.length),
		"accept-encoding": "identity",
	};
	const upstream = transport(
		{ hostname: options.upstreamHost, port: options.upstreamPort, method: req.method, path: url, headers },
		(response) => {
			const chunks: Buffer[] = [];
			res.writeHead(response.statusCode ?? 502, withoutHopByHop(response.headers));
			response.on("data", (chunk: Buffer) => {
				chunks.push(chunk);
				res.write(chunk);
			});
			response.on("end", () => {
				res.end();
				options.record({
					time,
					kind: "response",
					status: response.statusCode,
					headers: redactHeaders(response.headers),
					body: Buffer.concat(chunks).toString("utf8"),
				});
			});
		},
	);
	upstream.on("error", () => {
		if (!res.headersSent) res.writeHead(502);
		res.end();
	});
	upstream.end(body);
}

/** Starts the proxy on a free port of this Mac, and returns its address and a way to stop it. */
export function startRecordingProxy(options: ProxyOptions): Promise<RunningProxy> {
	const transport: Transport = options.secure
		? (request, callback) => secureRequest(request, callback)
		: (request, callback) => httpRequest(request, callback);
	const server: Server = createServer((req, res) => {
		forward(options, transport, req, res).catch(() => {
			if (!res.headersSent) res.writeHead(500);
			res.end();
		});
	});
	return new Promise((resolve) => {
		server.listen(0, LOOPBACK, () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			resolve({
				url: `http://${LOOPBACK}:${port}`,
				close: () =>
					new Promise((done) => {
						server.close(() => done());
						server.closeAllConnections();
					}),
			});
		});
	});
}
