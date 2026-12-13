import { createServer, type Server } from "node:http";

/** A fake ollama on 127.0.0.1: answers every chat request with "pong", and keeps each request body it was sent. */
export interface FakeOllama {
	server: Server;
	baseUrl: string;
	bodies: string[];
}

export function serveFakeOllama(): Promise<FakeOllama> {
	const bodies: string[] = [];
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk: Buffer) => {
			body += chunk.toString();
		});
		request.on("end", () => {
			bodies.push(body);
			const parsed = JSON.parse(body) as { stream?: boolean };
			const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
			if (parsed.stream === true) {
				response.writeHead(200, { "content-type": "text/event-stream" });
				const chunk = { id: "c1", object: "chat.completion.chunk", created: 1, model: "fake", choices: [{ index: 0, delta: { role: "assistant", content: "pong" }, finish_reason: null }] };
				const last = { id: "c1", object: "chat.completion.chunk", created: 1, model: "fake", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage };
				response.end(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(last)}\n\ndata: [DONE]\n\n`);
				return;
			}
			response.writeHead(200, { "content-type": "application/json" });
			response.end(JSON.stringify({ id: "c1", object: "chat.completion", created: 1, model: "fake", choices: [{ index: 0, message: { role: "assistant", content: "pong" }, finish_reason: "stop" }], usage }));
		});
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			if (typeof address !== "object" || address === null) throw new Error("no port");
			resolve({ server, baseUrl: `http://127.0.0.1:${address.port}/v1`, bodies });
		});
	});
}
