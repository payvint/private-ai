/**
 * A stub of the report page. It listens on 127.0.0.1 only, on a port Claude Code can read: coding sessions reach localhost,
 * so the stub needs no key. /ping answers 204; any other GET answers the stub's text.
 */
import { realpathSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import { CONFIG, LOOPBACK } from "../../src/config.ts";

export const DEFAULT_PORT = CONFIG.network.reportPort;

export interface ReportStub {
	url: string;
	close: () => Promise<void>;
}

function closeServer(server: Server): Promise<void> {
	return new Promise((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
	});
}

/** Starts the stub on 127.0.0.1. Port 0 picks a free port, which the tests use. */
export function startReportStub(port = DEFAULT_PORT): Promise<ReportStub> {
	const server = createServer((request, response) => {
		if (request.method !== "GET") {
			response.writeHead(405).end();
			return;
		}
		if (request.url === "/ping") {
			response.writeHead(204).end();
			return;
		}
		response.writeHead(200, { "content-type": "text/plain" }).end("private-ai report stub: no report yet\n");
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, LOOPBACK, () => {
			const address = server.address();
			const bound = typeof address === "object" && address !== null ? address.port : port;
			resolve({ url: `http://${LOOPBACK}:${bound}`, close: () => closeServer(server) });
		});
	});
}

/** True when this file is the program Node was started with. Real paths are compared, since Node loads symlinks as their targets. */
function isEntry(): boolean {
	try {
		return realpathSync(process.argv[1] ?? "") === fileURLToPath(import.meta.url);
	} catch {
		return false;
	}
}

if (isEntry()) {
	const port = Number(process.argv[2] ?? DEFAULT_PORT);
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("the port must be 1 to 65535");
	const stub = await startReportStub(port);
	console.log(`Report stub on ${stub.url}. /ping answers 204; any other GET answers the stub's text.`);
}
