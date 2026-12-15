/**
 * The one deny rule for your usual Claude Code settings in ~/.claude (architecture, section 2): file tools started the usual
 * way can't read ~/PrivateAI. Setup only offers it. It is written only when you ask for it, merged into the existing file,
 * and never written twice. Nothing else in ~/.claude is touched.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rule } from "./claude-code.ts";

export interface DenyOffer {
	/** Your home folder, which holds ~/.claude. */
	home: string;
	/** ~/PrivateAI, the folder the rule protects. */
	privateDir: string;
	/** True to write the rule; false to only print it. */
	apply: boolean;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the settings file as a JSON object. A file that isn't one throws, and nothing is written. */
function readSettings(path: string): Json {
	let value: unknown;
	try {
		value = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		throw new Error(`${path} is not valid JSON; nothing was changed`);
	}
	if (!isObject(value)) throw new Error(`${path} must hold a JSON object; nothing was changed`);
	return value;
}

/**
 * Returns the lines to show. With `apply` false it changes nothing; the lines say what to add and how. With `apply` true it
 * adds the rule, keeping every other key, and does nothing when the rule is already there.
 */
export function offerClaudeDeny(offer: DenyOffer): string[] {
	const dir = join(offer.home, ".claude");
	const path = join(dir, "settings.json");
	const ruleText = rule("Read", offer.privateDir);
	const existed = existsSync(path);
	const settings = existed ? readSettings(path) : {};
	const permissions = settings.permissions ?? {};
	if (!isObject(permissions)) throw new Error(`${path}: permissions must be an object; nothing was changed`);
	const deny = permissions.deny ?? [];
	if (!Array.isArray(deny)) throw new Error(`${path}: permissions.deny must be a list; nothing was changed`);
	if (deny.includes(ruleText)) return ["usual settings: the deny rule is already there"];
	if (!offer.apply) {
		return [
			`usual settings: not changed. To add this deny rule to ${path}, run setup with --apply-claude-deny:`,
			`  ${ruleText}`,
		];
	}
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const next = { ...settings, permissions: { ...permissions, deny: [...deny, ruleText] } };
	writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
	if (!existed) chmodSync(path, 0o600);
	return [`usual settings: added the deny rule to ${path}`];
}
