/**
 * The client for outside callers of the local queue (ticket 07): the dev copy, the evaluation runner and your real-model
 * runs. It says its class in the header, and it retries for a while when the service is down or restarting (config.json,
 * queue section). Anything else, such as a refusal from ollama, is not retried.
 */
import { CLASS_HEADER } from "./local-queue.ts";
import type { Klass } from "../core/lanes.ts";

export interface QueueCall {
	/** The queue's address, such as the loopback URL from config.json. */
	url: string;
	/** The path of ollama's API, such as /api/chat. */
	path: string;
	klass: Klass;
	body: unknown;
}

export interface RetryOptions {
	windowMs: number;
	intervalMs: number;
	fetch?: typeof fetch;
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
}

/** A reply the caller should try again for: the service is not there, or is restarting. */
function retryable(status: number): boolean {
	return status === 502 || status === 503 || status === 504;
}

/** A refusal that a retry would not change, such as a bad request. It is not retried. */
export class QueueRefused extends Error {}

type Attempt = { done: true; value: unknown } | { done: false; failure: unknown };

/** One try: the parsed reply, or the failure a retry may fix. A refusal is thrown. */
async function attemptOnce(call: QueueCall, fetchImpl: typeof fetch): Promise<Attempt> {
	try {
		const res = await fetchImpl(`${call.url}${call.path}`, {
			method: "POST",
			headers: { "content-type": "application/json", [CLASS_HEADER]: call.klass },
			body: JSON.stringify(call.body),
		});
		if (res.ok) return { done: true, value: await res.json() };
		if (!retryable(res.status)) throw new QueueRefused(`the queue answered ${res.status}`);
		return { done: false, failure: new Error(`the queue answered ${res.status}`) };
	} catch (error) {
		if (error instanceof QueueRefused) throw error;
		return { done: false, failure: error };
	}
}

/** Sends the call and returns the parsed reply. Throws the last failure once the window is spent. */
export async function callQueue(call: QueueCall, options: RetryOptions): Promise<unknown> {
	const fetchImpl = options.fetch ?? fetch;
	const now = options.now ?? Date.now;
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
	const deadline = now() + options.windowMs;
	let attempt = await attemptOnce(call, fetchImpl);
	while (!attempt.done) {
		if (now() + options.intervalMs > deadline) throw attempt.failure;
		await sleep(options.intervalMs);
		attempt = await attemptOnce(call, fetchImpl);
	}
	return attempt.value;
}
