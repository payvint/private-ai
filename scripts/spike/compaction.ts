/**
 * Check 6 (ticket 04): a local session compacts at about 12k tokens. pi can only summarize earlier turns, so the run
 * has three turns of about 5k tokens each, which together pass 12k, then a short turn. The compaction events are
 * printed as they come. Run it by hand, with a scratch agent folder.
 *
 *   PRIVATE_AI_AGENT_DIR=<scratch folder> node ... scripts/spike/compaction.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../../src/config.ts";
import { writeLocalModelFiles } from "../../src/host/agent-files.ts";
import { openLocalSession } from "../../src/host/pi-run.ts";

const agentDir = process.env.PRIVATE_AI_AGENT_DIR;
if (agentDir === undefined || agentDir === "") throw new Error("set PRIVATE_AI_AGENT_DIR to a scratch folder");
const models = JSON.parse(readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), "local-models.json"), "utf8")) as {
	text: string;
};
writeLocalModelFiles(agentDir, { baseUrl: `${paths().ollamaUrl}/v1`, id: models.text, contextWindow: 16_000, compactAt: 12_000 });

const session = await openLocalSession({ agentDir, modelId: models.text, record: () => undefined });
session.subscribe((event) => {
	if (event.type.includes("compact")) console.log(`event ${event.type}`);
});
const sentence = "The quick brown fox jumps over the lazy dog while the tired farmer counts the sheep. ";
for (const turn of [1, 2, 3]) {
	await session.prompt(`Note ${turn}. Reply with the word ok only.\n${sentence.repeat(250)}`);
	const last = session.messages.at(-1);
	const tokens = last?.role === "assistant" ? last.usage.totalTokens : 0;
	console.log(`after turn ${turn}: ${session.messages.length} messages, ${tokens} tokens reported`);
}
await session.prompt("Reply with the word done only.");
console.log(`after the short turn: ${session.messages.length} messages`);
session.dispose();
