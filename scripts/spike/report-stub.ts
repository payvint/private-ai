/**
 * Ticket 03: a stub of the report page (architecture section 2, "The report page"). It listens on 127.0.0.1 only. It answers
 * /ping with 204 and nothing else without the key from ~/PrivateAI/config, which no coding session can read. The key is
 * compared in constant time, and the server never prints it.
 */
import { timingSafeEqual } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_PORT = 8787;

export interface ReportStub {
	url: string;
	close: () => Promise<void>;
}

/** Reads the key from its file. A missing or short key is an error, so the stub never starts open. */
export function readKey(path: string): string {
	const key = readFileSync(path, "utf8").trim();
	if (key.length < 32) throw new Error(`${path} must hold a key of at least 32 characters`);
	return key;
}

function sameKey(given: string, key: string): boolean {
	const a = Buffer.from(given);
	const b = Buffer.from(key);
	return a.length === b.length && timingSafeEqual(a, b);
}

function closeServer(server: Server): Promise<void> {
	return new Promise((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
	});
}

/** Starts the stub on 127.0.0.1. Port 0 picks a free port, which the tests use. */
export function startReportStub(key: string, port = DEFAULT_PORT): Promise<ReportStub> {
	const server = createServer((request, response) => {
		if (request.method !== "GET") {
			response.writeHead(405).end();
			return;
		}
		if (request.url === "/ping") {
			response.writeHead(204).end();
			return;
		}
		const auth = request.headers.authorization ?? "";
		if (!auth.startsWith("Bearer ") || !sameKey(auth.slice("Bearer ".length), key)) {
			response.writeHead(401, { "content-type": "text/plain" }).end("unauthorized\n");
			return;
		}
		response.writeHead(200, { "content-type": "text/plain" }).end("private-ai report stub: no report yet\n");
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, "127.0.0.1", () => {
			const address = server.address();
			const bound = typeof address === "object" && address !== null ? address.port : port;
			resolve({ url: `http://127.0.0.1:${bound}`, close: () => closeServer(server) });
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
	const key = readKey(join(homedir(), "PrivateAI", "config", "report-key"));
	const stub = await startReportStub(key, port);
	console.log(`Report stub on ${stub.url}. /ping answers 204; everything else needs the key.`);
}
