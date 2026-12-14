/**
 * `npm run dev -- --ask "text"` (architecture, section 2): the dev copy. Its data sits in the repo's .dev folder, with
 * synthetic data only, and its local model calls wait in the service's queue. Without --ask it only prepares the folder.
 */
import { parseArgs } from "node:util";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, paths } from "../src/config.ts";
import { devFolders, devLocalClient } from "../src/host/dev.ts";
import { openDatabase } from "../src/store/database.ts";
import { privateFolder } from "../src/store/files.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ args: process.argv.slice(2), options: { ask: { type: "string" } } });
const folders = devFolders(repo, process.env);
const p = paths({ ...process.env, PRIVATE_AI_ROOT: folders.root, PRIVATE_AI_OUTBOX: folders.outbox });
privateFolder(p.root);
privateFolder(p.data);
mkdirSync(p.outbox, { recursive: true });
openDatabase(p.database).close();
console.log(`dev data: ${join(repo, CONFIG.dev.folder)} (synthetic only)`);
if (values.ask !== undefined) {
	const reply = await devLocalClient()({
		model: CONFIG.models.local.text,
		items: [{ label: "question", part: "content", text: values.ask }],
	});
	console.log(reply.text);
}
