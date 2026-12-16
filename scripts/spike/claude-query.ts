/**
 * Spike checks 1 and 2: one query through Claude Code's SDK, with the options the spike sets, sent through the logging proxy.
 * It makes one real request on your plan, so run it on the Mac, signed in
 * with your plan:
 *
 *   npm run spike
 *
 * It prints the messages' fields that report the plan's state and the extra usage (check 1), and the checks of the request
 * log (check 2).
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { pathToFileURL } from "node:url";
import { type Options, type SDKMessage, type SDKResultMessage, query } from "@anthropic-ai/claude-agent-sdk";
import { startProxy } from "../log-proxy.ts";
import { checkLog, type Finding, type LogRecord, planSignIn } from "./redact.ts";
import { CANARY, REQUEST_LOG, SYSTEM_PROMPT, USER_PROMPT, emptyCwd, ensureSpikeDirs, spikeModel } from "./shared.ts";
import { CONFIG } from "../../src/config.ts";

/** A small budget: one call costs far less, so a runaway call cannot spend much. */
const MAX_BUDGET_USD = CONFIG.models.claude.spikeBudgetUsd;

export interface SpikeRun {
	/** Check 1: the answer, and whether extra usage was in use. */
	plan: Finding[];
	/** Check 2: what the request held. */
	log: Finding[];
	/** Each message's type and top-level fields. */
	shapes: string[];
}

/**
 * The query's only environment variables. ANTHROPIC_BASE_URL sends its requests through the logging proxy. USER lets Claude
 * Code find your plan's sign-in: without it the query answers "Not logged in". Nothing else is passed.
 */
function spikeEnv(baseUrl: string): Record<string, string> {
	const user = process.env.USER;
	if (user === undefined) throw new Error("USER is not set, so Claude Code cannot find your plan's sign-in");
	return { USER: user, ANTHROPIC_BASE_URL: baseUrl };
}

function planFindings(messages: readonly SDKMessage[]): Finding[] {
	const result = messages.find((message): message is SDKResultMessage => message.type === "result");
	const limits = messages.flatMap((message) => (message.type === "rate_limit_event" ? [message.rate_limit_info] : []));
	const overage = limits.some((info) => info.isUsingOverage === true || info.overageInUse === true);
	const models = result ? Object.keys(result.modelUsage) : [];
	const init = messages.find((message) => message.type === "system" && message.subtype === "init");
	const source = init !== undefined && "apiKeySource" in init ? String(init.apiKeySource) : undefined;
	return [
		planSignIn(source),
		{
			check: "answers-on-plan",
			ok: result?.subtype === "success" && !result.is_error,
			detail: result ? `result: ${result.subtype}` : "no result message",
		},
		{
			check: "no-extra-usage",
			ok: !overage,
			detail: overage ? "a rate-limit message reports extra usage in use" : "no rate-limit message reports extra usage in use",
		},
		{
			check: "only-haiku",
			ok: models.length > 0 && models.every((model) => model.includes("haiku")),
			detail: `models used: ${models.join(", ") || "none"}`,
		},
	];
}

function readLog(): LogRecord[] {
	if (!existsSync(REQUEST_LOG)) return [];
	return readFileSync(REQUEST_LOG, "utf8")
		.split("\n")
		.filter((line) => line.trim().length > 0)
		.map((line) => JSON.parse(line) as LogRecord);
}

/** Runs the spike once: one query through the logging proxy, then the checks of its log. */
export async function runSpike(): Promise<SpikeRun> {
	ensureSpikeDirs();
	const model = spikeModel();
	rmSync(REQUEST_LOG, { force: true });
	const proxy = await startProxy();
	const cwd = emptyCwd();
	const options: Options = {
		tools: [],
		permissionMode: "dontAsk",
		settingSources: [],
		persistSession: false,
		model,
		cwd,
		maxTurns: 1,
		maxBudgetUsd: MAX_BUDGET_USD,
		systemPrompt: SYSTEM_PROMPT,
		env: spikeEnv(proxy.url),
	};
	const messages: SDKMessage[] = [];
	try {
		for await (const message of query({ prompt: USER_PROMPT, options })) messages.push(message);
	} finally {
		await proxy.close();
		rmSync(cwd, { recursive: true, force: true });
	}
	const forbidden = [
		{ label: "home folder", text: homedir() },
		{ label: "machine name", text: hostname() },
	];
	return {
		plan: planFindings(messages),
		log: checkLog(readLog(), { canary: CANARY, systemPrompt: SYSTEM_PROMPT, forbidden }),
		shapes: [...new Set(messages.map((message) => `${message.type}: ${Object.keys(message).join(", ")}`))],
	};
}

function printFindings(findings: readonly Finding[]): void {
	for (const finding of findings) console.log(`${finding.ok ? "PASS" : "FAIL"} ${finding.check}: ${finding.detail}`);
}

async function main(): Promise<number> {
	const run = await runSpike();
	console.log("Messages (type: top-level fields):");
	for (const shape of run.shapes) console.log(`  ${shape}`);
	const all = [...run.plan, ...run.log];
	printFindings(all);
	return all.every((finding) => finding.ok) ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	main().then(
		(code) => {
			process.exitCode = code;
		},
		(error: unknown) => {
			console.error(error instanceof Error ? error.message : String(error));
			process.exitCode = 2;
		},
	);
}
