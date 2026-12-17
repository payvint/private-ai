/**
 * The service's pi session, for one prompt (architecture, section 3): it opens pi's SDK over the local model's folder,
 * loads the test extension, runs the prompt, and returns the answer. Only the local provider is allowed.
 */
import {
	type AgentSession,
	createAgentSession,
	DefaultResourceLoader,
	type ExtensionAPI,
	ModelRuntime,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { LOCAL_PROVIDER } from "./agent-files.ts";
import { type HostEvent, recordingExtension } from "./extension.ts";

export interface PromptRun {
	agentDir: string;
	modelId: string;
	prompt: string;
	record: (event: HostEvent) => void;
	marker?: string;
}

/** Opens a pi session over the local model, with the given extension loaded. Only the local provider is allowed. The caller disposes it. */
export async function openSession(agentDir: string, modelId: string, extension: (pi: ExtensionAPI) => void): Promise<AgentSession> {
	const runtime = await ModelRuntime.create({
		modelsPath: join(agentDir, "models.json"),
		authPath: join(agentDir, "auth.json"),
		allowModelNetwork: false,
	});
	const model = runtime.getModel(LOCAL_PROVIDER, modelId);
	if (model === undefined) throw new Error(`the local model ${modelId} is not configured`);
	const resourceLoader = new DefaultResourceLoader({
		cwd: agentDir,
		agentDir,
		extensionFactories: [extension],
	});
	await resourceLoader.reload();
	const { session } = await createAgentSession({
		resourceLoader,
		sessionManager: SessionManager.inMemory(),
		modelRuntime: runtime,
		model,
		cwd: agentDir,
		agentDir,
	});
	return session;
}

/** Opens a pi session over the local model, with the test extension loaded. The caller disposes it. */
export function openLocalSession(run: Omit<PromptRun, "prompt">): Promise<AgentSession> {
	return openSession(run.agentDir, run.modelId, recordingExtension(run.record, run.marker));
}

/** One prompt in a new session, and its answer. */
export async function runPrompt(run: PromptRun): Promise<string> {
	const session = await openLocalSession(run);
	try {
		await session.prompt(run.prompt);
		return answerText(session.messages);
	} finally {
		session.dispose();
	}
}

/** The text of the last assistant message, or nothing when the answer has no text. */
export function answerText(messages: readonly { role: string; content?: unknown }[]): string {
	const last = [...messages].reverse().find((message) => message.role === "assistant");
	if (!Array.isArray(last?.content)) return "";
	return last.content
		.map((block: unknown) => (isText(block) ? block.text : ""))
		.join("");
}

function isText(block: unknown): block is { type: "text"; text: string } {
	return typeof block === "object" && block !== null && (block as { type?: unknown }).type === "text";
}
