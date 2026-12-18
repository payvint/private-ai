/**
 * The local model client (architecture, section 8): one call to ollama's native chat endpoint, with the schema in its
 * `format` field when the step has one. It answers only from this Mac (ADR 10).
 */
import type { JsonSchema } from "@earendil-works/pi-schema";
import { assertOnThisMac } from "../privacy/local-url.ts";
import type { Item, Tokens } from "./types.ts";

export interface LocalChat {
	model: string;
	items: readonly Item[];
	schema?: JsonSchema;
	/** How much the model varies its answer. Undefined leaves the model's default. */
	temperature?: number;
}

export interface LocalReply {
	text: string;
	/** The payload as sent. */
	request: unknown;
	/** The reply as ollama sent it. */
	response: unknown;
	tokens: Tokens;
	/** True when the model ran out of its output limit before it finished. */
	truncated: boolean;
}

export type LocalClient = (chat: LocalChat) => Promise<LocalReply>;

/** How hard the model reasons before it answers: off, or a level the model supports (models.local.reasoningEffort). */
export type Reasoning = false | "low" | "medium" | "high";

/** The reasoning setting from config.json: "off", or a level the model supports. Anything else is a config error. */
export function reasoningOf(value: string): Reasoning {
	if (value === "off") return false;
	if (value === "low" || value === "medium" || value === "high") return value;
	throw new Error(`models.local.reasoningEffort must be off, low, medium or high, not ${value}`);
}

export interface OllamaOptions {
	url: string;
	/** The output limit for one reply (models.local.maxTokens in config.json). */
	maxTokens: number;
	/** The model's context window, sent as num_ctx so ollama uses the window config sets (ADR 31). */
	contextWindow: number;
	/** The reasoning setting sent as ollama's `think` field. Undefined sends nothing. */
	think?: Reasoning;
	fetch?: typeof fetch;
}

interface OllamaChatReply {
	message?: { content?: string };
	done_reason?: string;
	prompt_eval_count?: number;
	eval_count?: number;
}

/** The chat messages: the rules as the system message, the content as the user message. */
export function messagesFor(items: readonly Item[]): { role: "system" | "user"; content: string }[] {
	const rules = items.filter((item) => item.part === "rules").map((item) => item.text);
	const content = items.filter((item) => item.part === "content").map((item) => item.text);
	const messages: { role: "system" | "user"; content: string }[] = [];
	if (rules.length > 0) messages.push({ role: "system", content: rules.join("\n\n") });
	messages.push({ role: "user", content: content.join("\n\n") });
	return messages;
}

/** A client for the one local model. It checks the URL once, when it is made. */
export function ollamaClient(options: OllamaOptions): LocalClient {
	assertOnThisMac(options.url);
	const fetchImpl = options.fetch ?? fetch;
	return async (chat) => {
		const body = {
			model: chat.model,
			stream: false,
			messages: messagesFor(chat.items),
			...(chat.schema === undefined ? {} : { format: chat.schema }),
			...(options.think === undefined ? {} : { think: options.think }),
			options: { num_ctx: options.contextWindow, num_predict: options.maxTokens, ...(chat.temperature === undefined ? {} : { temperature: chat.temperature }) },
		};
		const res = await fetchImpl(`${options.url}/api/chat`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		if (!res.ok) throw new Error(`the local model answered ${res.status}`);
		const json = (await res.json()) as OllamaChatReply;
		return {
			text: json.message?.content ?? "",
			request: body,
			response: json,
			tokens: { input: json.prompt_eval_count, output: json.eval_count },
			truncated: json.done_reason === "length",
		};
	};
}
