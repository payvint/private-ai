/**
 * A fake of ollama's native API on this Mac's loopback address: it records every request, and answers with what the
 * test's handler returns. It stands in for the real local model in every test.
 */
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeRequest {
	path: string;
	body: string;
	headers: IncomingHttpHeaders;
}

export interface FakeReply {
	status?: number;
	/** A JSON body, unless `chunks` is set. */
	json?: unknown;
	/** Written one after another, for a streamed reply. */
	chunks?: string[];
}

export type FakeHandler = (request: FakeRequest) => FakeReply | Promise<FakeReply>;

export interface FakeOllama {
	url: string;
	requests: FakeRequest[];
	close(): Promise<void>;
}

/** The native chat reply shape, as ollama sent it on this Mac (checked with one real call). */
export function chatReply(content: string, extra: Record<string, unknown> = {}): FakeReply {
	return {
		json: {
			model: "fake",
			message: { role: "assistant", content },
			done: true,
			done_reason: "stop",
			prompt_eval_count: 12,
			eval_count: 5,
			...extra,
		},
	};
}

export function serveFakeOllama(handler: FakeHandler): Promise<FakeOllama> {
	const requests: FakeRequest[] = [];
	const server: Server = createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", () => {
			void (async () => {
				const request: FakeRequest = { path: req.url ?? "", body: Buffer.concat(chunks).toString("utf8"), headers: req.headers };
				requests.push(request);
				const reply = await handler(request);
				res.writeHead(reply.status ?? 200, { "content-type": "application/json" });
				if (reply.chunks !== undefined) {
					for (const chunk of reply.chunks) res.write(chunk);
					res.end();
				} else {
					res.end(JSON.stringify(reply.json ?? {}));
				}
			})();
		});
	});
	return new Promise((resolve) => {
		server.listen(0, "127.0.0.1", () => {
			const port = (server.address() as AddressInfo).port;
			resolve({
				url: `http://127.0.0.1:${port}`,
				requests,
				close: () =>
					new Promise((done) => {
						server.close(() => done());
						server.closeAllConnections();
					}),
			});
		});
	});
}
