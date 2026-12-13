/**
 * Stubs of the two localhost servers the service will have (architecture, sections 3 and 14), until their tickets: the
 * local queue, and the report page. Both answer on 127.0.0.1 only.
 */
import { createServer, type Server } from "node:http";
import { CONFIG } from "../config.ts";

export const REPORT_PORT = CONFIG.network.reportPort;
export const QUEUE_PORT = CONFIG.network.queuePort;

export interface Answer {
	status: number;
	body: string;
}

const READ = new Set(["GET", "HEAD"]);

/** What a stub answers to a request, without the socket, so the rules can be tested alone. */
export function answer(kind: "queue" | "report", method: string, path: string): Answer {
	if (!READ.has(method)) return { status: 405, body: "" };
	if (kind === "report") return path === "/" ? { status: 200, body: "report stub\n" } : { status: 404, body: "" };
	return path === "/ping" ? { status: 204, body: "" } : { status: 404, body: "" };
}

/** A stub on 127.0.0.1, on the given port (0 for any free port). */
export function serveStub(kind: "queue" | "report", port: number): Promise<Server> {
	const server = createServer((request, response) => {
		const reply = answer(kind, request.method ?? "", request.url ?? "/");
		response.writeHead(reply.status, { "content-type": "text/plain" });
		response.end(reply.body);
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, CONFIG.network.host, () => resolve(server));
	});
}
