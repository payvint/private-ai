/**
 * The spike's localhost API (architecture, section 3): the spike's tasks are made and answered through it, as the
 * report page and Telegram will do later. Only 127.0.0.1 serves it.
 */
import { createServer, type Server } from "node:http";
import { asTaskId, type Spike } from "./durable.ts";
import { CONFIG } from "../config.ts";

export const SPIKE_PORT = CONFIG.network.spikePort;
const MAX_SECONDS = CONFIG.spike.maxSleepSeconds;

export interface Reply {
	status: number;
	body: Record<string, unknown>;
}

type Handler = (spike: Spike, url: URL, now: () => number) => Promise<Reply>;

function whole(text: string | null, min: number, max: number): number | undefined {
	const value = Number(text);
	return text !== null && Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}

function taskOf(url: URL): number | undefined {
	return whole(url.searchParams.get("task"), 1, Number.MAX_SAFE_INTEGER);
}

const notFound: Reply = { status: 404, body: { error: "not found" } };
const badRequest: Reply = { status: 400, body: { error: "bad request" } };

const handlers: Record<string, Handler> = {
	"POST /spike/sleep": async (spike, url, now) => {
		const seconds = whole(url.searchParams.get("seconds"), 1, MAX_SECONDS);
		if (seconds === undefined) return badRequest;
		return { status: 201, body: { task: await spike.sleep(now() + seconds * 1000) } };
	},
	"POST /spike/ask": async (spike) => ({ status: 201, body: { task: await spike.ask() } }),
	"POST /spike/answer": async (spike, url) => {
		const task = taskOf(url);
		const text = url.searchParams.get("text");
		if (task === undefined || text === null) return badRequest;
		return { status: 200, body: { result: await spike.answer(asTaskId(task), text) } };
	},
	"GET /spike/status": async (spike, url) => {
		const task = taskOf(url);
		if (task === undefined) return badRequest;
		const status = await spike.status(asTaskId(task));
		return status === undefined ? notFound : { status: 200, body: { ...status } };
	},
};

/** One request, answered. Unknown routes get a 404. */
export async function spikeRoute(spike: Spike, method: string, url: URL, now: () => number): Promise<Reply> {
	const handler = handlers[`${method} ${url.pathname}`];
	return handler ? handler(spike, url, now) : notFound;
}

/** The API on 127.0.0.1, on the given port (0 for any free port). */
export function serveSpike(spike: Spike, port: number, now: () => number = Date.now): Promise<Server> {
	const server = createServer((request, response) => {
		const url = new URL(request.url ?? "/", `http://${CONFIG.network.host}`);
		spikeRoute(spike, request.method ?? "", url, now).then((reply) => {
			response.writeHead(reply.status, { "content-type": "application/json" });
			response.end(JSON.stringify(reply.body));
		}, () => {
			response.writeHead(500, { "content-type": "application/json" });
			response.end(JSON.stringify({ error: "internal" }));
		});
	});
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, CONFIG.network.host, () => resolve(server));
	});
}
