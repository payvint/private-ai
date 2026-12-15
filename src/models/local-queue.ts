/**
 * The local queue (ticket 07; ADR 15): an endpoint on this Mac that speaks ollama's API for the inference calls we use, and
 * forwards each one to ollama in queue order. A caller says its class in a header; a caller that doesn't is coding, the
 * last class. It only orders and forwards: each caller keeps its own log. A reply streams through as ollama writes it, and
 * the local lane is held until the reply ends or the caller goes away. A caller that goes away while queued never reaches
 * ollama.
 */
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { LOOPBACK } from "../config.ts";
import { CLASSES, type Klass } from "../core/classes.ts";
import type { Lanes } from "../core/lanes.ts";
import { assertOnThisMac } from "../privacy/local-url.ts";

export const CLASS_HEADER = "x-private-ai-class";

/** The inference paths the queue passes on. Anything else (pulls, deletes, listings) is refused without using the lane. */
export const INFERENCE_PATHS: readonly string[] = ["/api/chat", "/api/generate", "/v1/chat/completions"];

/** The class a caller asked for. Anything missing or unknown is coding, the last class. */
export function classOf(header: string | string[] | undefined): Klass {
	const value = Array.isArray(header) ? header[0] : header;
	return (CLASSES as readonly string[]).includes(value ?? "") ? (value as Klass) : "coding";
}

export interface QueueOptions {
	lanes: Lanes;
	/** ollama's address, which must answer from this Mac. */
	upstream: string;
	port: number;
	fetch?: typeof fetch;
}

export interface RunningQueue {
	url: string;
	close(): Promise<void>;
}

function readAll(req: IncomingMessage): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", () => resolve(Buffer.concat(chunks)));
		req.on("error", reject);
	});
}

function headersFor(incoming: IncomingHttpHeaders): Record<string, string> {
	const contentType = incoming["content-type"];
	return typeof contentType === "string" ? { "content-type": contentType } : {};
}

/** Sends one request to ollama and copies its reply to the caller as it arrives. */
async function forward(options: QueueOptions, req: IncomingMessage, res: ServerResponse, body: Buffer, signal: AbortSignal): Promise<void> {
	if (signal.aborted) return;
	const fetchImpl = options.fetch ?? fetch;
	const upstream = await fetchImpl(`${options.upstream}${req.url ?? "/"}`, {
		method: "POST",
		headers: headersFor(req.headers),
		body: new Uint8Array(body),
		signal,
	});
	res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json" });
	if (upstream.body !== null) {
		for await (const chunk of upstream.body) res.write(chunk);
	}
	res.end();
}

async function handle(options: QueueOptions, req: IncomingMessage, res: ServerResponse): Promise<void> {
	const path = (req.url ?? "").split("?")[0] ?? "";
	if (req.method !== "POST" || !INFERENCE_PATHS.includes(path)) {
		res.writeHead(404);
		res.end();
		return;
	}
	// Watched from arrival, so a caller who leaves while its request waits for the lane is noticed before ollama is asked.
	const controller = new AbortController();
	res.on("close", () => {
		if (!res.writableEnded) controller.abort();
	});
	const body = await readAll(req);
	const klass = classOf(req.headers[CLASS_HEADER]);
	await options.lanes.run("local", klass, () => forward(options, req, res, body, controller.signal));
}

/** Starts the queue on this Mac's loopback address. It refuses to start when ollama's address is not on this Mac. */
export function startLocalQueue(options: QueueOptions): Promise<RunningQueue> {
	assertOnThisMac(options.upstream);
	const server: Server = createServer((req, res) => {
		handle(options, req, res).catch(() => {
			if (!res.headersSent) res.writeHead(502);
			res.end();
		});
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(options.port, LOOPBACK, () => {
			// The port it bound: the one asked for, or a free one when the asked port is 0.
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : options.port;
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
