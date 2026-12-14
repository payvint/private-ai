/**
 * A fake of Claude Code's SDK query: it yields scripted messages, records each call, and can fail after some of them.
 * It also has a fake proxy, so a Claude step runs with no network.
 */
import type { ProxyRecord, RunningProxy } from "../../src/models/proxy.ts";
import type { QueryFn, SdkMessage } from "../../src/models/claude.ts";

export interface QueryCall {
	prompt: string;
	options: Record<string, unknown>;
}

export interface FakeQuery {
	query: QueryFn;
	calls: QueryCall[];
}

export interface FakeQueryOptions {
	/** Throw after this many messages have been yielded. Undefined: never throw. */
	throwAfter?: number;
}

export function fakeQuery(script: readonly SdkMessage[], behaviour: FakeQueryOptions = {}): FakeQuery {
	const calls: QueryCall[] = [];
	const query: QueryFn = ({ prompt, options }) => {
		calls.push({ prompt, options });
		return (async function* () {
			let yielded = 0;
			for (const message of script) {
				if (behaviour.throwAfter === yielded) throw new Error("the SDK failed on the way");
				yield message;
				yielded++;
			}
			if (behaviour.throwAfter === yielded) throw new Error("the SDK failed at the end");
		})();
	};
	return { query, calls };
}

/** A successful result message, as the SDK ends a call with. */
export function successResult(overrides: Record<string, unknown> = {}): SdkMessage {
	return {
		type: "result",
		subtype: "success",
		is_error: false,
		result: "fake answer",
		total_cost_usd: 0.01,
		usage: { input_tokens: 40, output_tokens: 9, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 },
		...overrides,
	};
}

export interface FakeProxy {
	start: (record: (entry: ProxyRecord) => void) => Promise<RunningProxy>;
	/** How many proxies were started and closed. */
	started: number;
	closed: number;
}

/** A proxy that starts and closes without a socket, and writes the records a test gives it. */
export function fakeProxy(records: readonly ProxyRecord[] = []): FakeProxy {
	const proxy: FakeProxy = {
		started: 0,
		closed: 0,
		start: async (record) => {
			proxy.started++;
			for (const entry of records) record(entry);
			return {
				url: "http://127.0.0.1:1",
				close: async () => {
					proxy.closed++;
				},
			};
		},
	};
	return proxy;
}
