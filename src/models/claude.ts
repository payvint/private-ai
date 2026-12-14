/**
 * A Claude step: one query through Claude Code's SDK, with the options of architecture section 8 (ADR 8, ADR 10). The
 * caller passes labelled items the gateway has already checked; this module never sees a raw prompt string.
 * It never imports the SDK: the caller passes `query`, so the tests run on a fake.
 */
import type { JsonSchema } from "@earendil-works/pi-schema";
import type { Level } from "../privacy/admit.ts";
import type { ProxyRecord, RunningProxy } from "./proxy.ts";
import type { ClaudeEntry } from "./table.ts";
import type { Item, Tokens } from "./types.ts";

/** One message of the SDK's stream. Only the fields read here are typed. */
export interface SdkMessage {
	type: string;
	[field: string]: unknown;
}

export type QueryFn = (params: { prompt: string; options: Record<string, unknown> }) => AsyncIterable<SdkMessage>;

export interface ClaudeDeps {
	query: QueryFn;
	/** Starts the logging proxy, which hands each of its records to `record`. */
	startProxy: (record: (entry: ProxyRecord) => void) => Promise<RunningProxy>;
	/** An empty folder for the step's working directory, and its removal afterwards. */
	newFolder: () => string;
	releaseFolder: (path: string) => void;
	/** The login user, which the SDK needs to find your plan's sign-in. */
	user: string;
}

export interface ClaudeStep {
	entry: ClaudeEntry;
	level: Level;
	items: readonly Item[];
	schema?: JsonSchema;
}

export interface ClaudeReply {
	/** The text of the answer, when the call succeeded. */
	text: string;
	/** The schema's value, when the step has a schema and the call succeeded. */
	structured?: unknown;
	/** Why the call did not succeed, such as the SDK's end reason. Undefined on success. */
	failure?: string;
	/** The options and text as sent. */
	request: unknown;
	/** Every SDK message, in order. */
	response: SdkMessage[];
	/** The proxy's records of the request and the response: the raw traffic, without the login headers. */
	proxy: ProxyRecord[];
	cost: number;
	tokens: Tokens;
	planUsage?: unknown;
}

const WEB_TOOLS = ["WebSearch", "WebFetch"];

function textOf(items: readonly Item[], part: Item["part"]): string {
	return items
		.filter((item) => item.part === part)
		.map((item) => item.text)
		.join("\n\n");
}

/** The SDK's options for a step (architecture, section 8). Pure: the tests read them back from the fake. */
export function optionsFor(step: ClaudeStep, proxyUrl: string, cwd: string, user: string): Record<string, unknown> {
	const tools = step.entry.tools === "web" ? WEB_TOOLS : [];
	return {
		model: step.level.model,
		effort: step.level.effort,
		systemPrompt: textOf(step.items, "rules"),
		tools,
		allowedTools: tools,
		permissionMode: "dontAsk",
		settingSources: [],
		persistSession: false,
		cwd,
		maxTurns: step.entry.maxTurns,
		maxBudgetUsd: step.entry.maxBudgetUsd,
		env: { USER: user, ANTHROPIC_BASE_URL: proxyUrl },
		...(step.schema === undefined ? {} : { outputFormat: { type: "json_schema", schema: step.schema } }),
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function tokensOf(usage: unknown): Tokens {
	if (!isRecord(usage)) return {};
	const number = (key: string): number | undefined => (typeof usage[key] === "number" ? usage[key] : undefined);
	const cache = (number("cache_read_input_tokens") ?? 0) + (number("cache_creation_input_tokens") ?? 0);
	return { input: number("input_tokens"), output: number("output_tokens"), cache };
}

/** Reads the stream's end: the result message, the plan's usage, and the cost. Pure. */
export function readReply(messages: readonly SdkMessage[]): Omit<ClaudeReply, "request" | "proxy"> {
	const results = messages.filter((message) => message.type === "result");
	const result = results[results.length - 1];
	const limits = messages.filter((message) => message.type === "rate_limit_event");
	const lastLimit = limits[limits.length - 1];
	const planUsage = lastLimit?.rate_limit_info;
	if (result === undefined) return { text: "", failure: "the call ended without a result", response: [...messages], cost: 0, tokens: {}, planUsage };
	const cost = typeof result.total_cost_usd === "number" ? result.total_cost_usd : 0;
	const tokens = tokensOf(result.usage);
	if (result.subtype !== "success" || result.is_error === true) {
		return { text: "", failure: `the call ended: ${String(result.subtype)}`, response: [...messages], cost, tokens, planUsage };
	}
	return {
		text: typeof result.result === "string" ? result.result : "",
		structured: result.structured_output,
		response: [...messages],
		cost,
		tokens,
		planUsage,
	};
}

/**
 * Runs one Claude step. When the query throws, what it streamed so far is kept, with the proxy's records and a failure
 * that does not carry the error's text. The proxy and the working folder are released in every case.
 */
export async function runClaudeStep(deps: ClaudeDeps, step: ClaudeStep): Promise<ClaudeReply> {
	const records: ProxyRecord[] = [];
	const proxy = await deps.startProxy((entry) => records.push(entry));
	const folder = deps.newFolder();
	const prompt = textOf(step.items, "content");
	const options = optionsFor(step, proxy.url, folder, deps.user);
	const request = { prompt, options };
	const messages: SdkMessage[] = [];
	let threw = false;
	try {
		for await (const message of deps.query({ prompt, options })) messages.push(message);
	} catch {
		threw = true;
	} finally {
		await proxy.close();
		deps.releaseFolder(folder);
	}
	const reply = readReply(messages);
	return { ...reply, failure: threw ? "the call threw" : reply.failure, request, proxy: records };
}
