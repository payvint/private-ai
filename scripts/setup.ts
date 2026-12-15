/**
 * `npm run setup`: sets up private-ai on this Mac, and can run again with the same result. It creates your private folder
 * and the live copy's folders, writes Claude Code's configuration for private-ai and prints it, and checks that the usual
 * Claude Code settings still have their rule. The steps live in src/setup/setup.ts, where the tests cover them.
 *
 *   npm run setup                         prints the usual settings' rule, and changes nothing there
 *   npm run setup -- --apply-claude-deny  also adds that rule to ~/.claude/settings.json
 */
import { parseArgs } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";
import { CONFIG } from "../src/config.ts";
import { HOOK_SOURCE, readSetupConfig } from "../src/setup/claude-code.ts";
import { runSetup, type SetupRoots } from "../src/setup/setup.ts";

const { values } = parseArgs({ options: { "apply-claude-deny": { type: "boolean", default: false } } });
const home = homedir();
const setup = readSetupConfig(CONFIG);
const roots: SetupRoots = {
	home,
	aiWork: join(home, CONFIG.folders.aiWork),
	privateDir: join(home, CONFIG.folders.privateFolder),
	live: join(home, CONFIG.folders.aiWork, CONFIG.folders.live),
	node: process.execPath,
	toolFolders: setup.toolFolders.map((folder) => join(home, folder)),
	paiCode: setup.paiCode,
	hookSource: HOOK_SOURCE,
	user: process.env.USER ?? "",
};
for (const line of runSetup(roots, { applyClaudeDeny: values["apply-claude-deny"] === true })) console.log(line);
