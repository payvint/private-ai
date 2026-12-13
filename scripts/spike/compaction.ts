/**
 * Check 6 (ticket 04): a local session compacts at the threshold the config sets (models.local: the context window less the
 * reserve). pi can only summarize earlier turns, so the run has several long turns, which together pass the threshold,
 * then a short turn. The compaction events are printed as they come. Run it by hand, with a scratch agent folder.
 *
 *   PRIVATE_AI_AGENT_DIR=<scratch folder> node ... scripts/spike/compaction.ts
 */
import { CONFIG, paths } from "../../src/config.ts";
import { writeLocalModelFiles } from "../../src/host/agent-files.ts";
import { openLocalSession } from "../../src/host/pi-run.ts";

const agentDir = process.env.PRIVATE_AI_AGENT_DIR;
if (agentDir === undefined || agentDir === "") throw new Error("set PRIVATE_AI_AGENT_DIR to a scratch folder");
const { text: id, contextWindow, reserveTokens } = CONFIG.models.local;
const compactAt = contextWindow - reserveTokens;
writeLocalModelFiles(agentDir, { baseUrl: `${paths().ollamaUrl}/v1`, id, contextWindow, compactAt });

const session = await openLocalSession({ agentDir, modelId: id, record: () => undefined });
session.subscribe((event) => {
	if (event.type.includes("compact")) console.log(`event ${event.type}`);
});
const sentence = "The quick brown fox jumps over the lazy dog while the tired farmer counts the sheep. ";
const { compactionTurns, compactionRepeatsPerTurn } = CONFIG.spike;
for (let turn = 1; turn <= compactionTurns; turn++) {
	await session.prompt(`Note ${turn}. Reply with the word ok only.\n${sentence.repeat(compactionRepeatsPerTurn)}`);
	const last = session.messages.at(-1);
	const tokens = last?.role === "assistant" ? last.usage.totalTokens : 0;
	console.log(`after turn ${turn}: ${session.messages.length} messages, ${tokens} tokens reported`);
}
await session.prompt("Reply with the word done only.");
console.log(`after the short turn: ${session.messages.length} messages`);
session.dispose();
