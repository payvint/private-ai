/**
 * Writes Claude Code's configuration for private-ai into ~/PrivateAI, and the state file that marks Claude Code's first-run
 * setup as done. `npm run setup` runs this (src/setup/setup.ts). Every root is a parameter, so tests use temporary folders.
 * A run is idempotent: it keeps every key of the state file (the login is there), and rewrites the rest. It never touches
 * ~/.claude.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "../config.ts";

export interface Roots {
	/** Your home folder. */
	home: string;
	/** ~/AI_Work: the only folder a coding session may read and write. */
	aiWork: string;
	/** ~/PrivateAI: your data and the configuration. No coding session may read it. */
	privateDir: string;
	/** The Node program that runs the hook and pai-code. */
	node: string;
	/** Absolute tool folders a coding session may read back, such as ~/.npm. */
	toolFolders: string[];
	/** pai-code's model and effort, from config.json. */
	paiCode: { model: string; effort: string };
	/** The file the hook is copied from. */
	hookSource: string;
}

const HOOK_FLAGS = "--experimental-strip-types --no-warnings=ExperimentalWarning";

/** A path that goes into a shell command or a settings rule must be plain: no spaces, quotes or dollar signs. */
function safePath(path: string): string {
	if (!/^[A-Za-z0-9._/@+-]+$/.test(path)) throw new Error(`path is not plain enough for the config: ${path}`);
	return path;
}

/** Claude Code's permission rules take an absolute path as "//" and the path without its leading slash. */
export function rule(tool: string, path: string): string {
	return `${tool}(//${safePath(path).replace(/^\//, "")}/**)`;
}

export function configDir(roots: Roots): string {
	return join(roots.privateDir, CONFIG.folders.config, CONFIG.folders.claudeCode);
}

export function guardPath(roots: Roots): string {
	return join(configDir(roots), "hooks", "guard-hook.ts");
}

/**
 * Claude Code's own temporary folder for your user, which its sandbox gives its commands. The path is checked on the Mac (U).
 * Without a user id (not macOS), the folder is unknown, so the settings can't be written.
 */
export function claudeTempFolder(uid: number | undefined): string {
	if (uid === undefined) throw new Error("this platform has no user id, so Claude Code's temporary folder is unknown");
	return `/private/tmp/claude-${uid}`;
}

/** The private ports, as plain numbers after the hook's folder argument. */
function privatePortArgs(): string {
	return CONFIG.network.privatePorts.map((port) => ` ${port}`).join("");
}

/** The settings file Claude Code reads from CLAUDE_CONFIG_DIR (user settings). */
export function buildSettings(roots: Roots): Record<string, unknown> {
	const work = roots.aiWork;
	const priv = roots.privateDir;
	return {
		sandbox: {
			enabled: true,
			autoAllowBashIfSandboxed: true,
			allowUnsandboxedCommands: false,
			// Commands may reach localhost, so a coding session can test the app it builds. No proxy is set, so the private
			// ports are not blocked for commands such as curl. Whether the sandbox can block one port is checked on the Mac (U).
			network: { allowLocalBinding: true },
			filesystem: {
				denyRead: [safePath(roots.home), "/private/tmp", "/private/var/folders"],
				allowRead: [safePath(work), ...roots.toolFolders.map(safePath), safePath(claudeTempFolder(process.getuid?.()))],
				allowWrite: [safePath(work)],
			},
		},
		permissions: {
			allow: [rule("Read", work), rule("Edit", work), rule("Write", work)],
			deny: [rule("Read", priv), rule("Edit", priv), rule("Write", priv), "mcp__garmin-coach"],
		},
		hooks: {
			PreToolUse: [
				{
					matcher: "Read|Edit|Write|MultiEdit|NotebookEdit|Grep|Glob|WebFetch",
					hooks: [
						{
							type: "command",
							command: `${safePath(roots.node)} ${HOOK_FLAGS} ${safePath(guardPath(roots))} ${safePath(work)}${privatePortArgs()}`,
							onFailure: "block",
						},
					],
				},
			],
		},
	};
}

/**
 * The pai-code command. It refuses to start unless it runs inside ~/AI_Work (compared by real path), and unless the hook
 * blocks a test read outside it. Then it starts Claude Code with its own configuration, the model and effort from config,
 * and no API key in the environment, so the session uses your plan. It unsets the hook's test opt-out, so a shell that sets
 * it can't turn the hook off.
 */
export function paiCodeScript(roots: Roots): string {
	const work = safePath(roots.aiWork);
	return `#!/bin/sh
# pai-code: starts Claude Code for private-ai, with its own configuration.
set -eu
unset PRIVATE_AI_HOOK_IMPORT
NODE='${safePath(roots.node)}'
GUARD='${safePath(guardPath(roots))}'
WORK='${work}'
CONFIG_DIR='${safePath(configDir(roots))}'
REAL_WORK=$(cd "$WORK" && pwd -P)
REAL_PWD=$(pwd -P)
case "$REAL_PWD" in
  "$REAL_WORK"|"$REAL_WORK"/*) ;;
  *) echo "pai-code: start it inside $WORK" >&2; exit 1 ;;
esac
set +e
printf '%s' '{"tool_name":"Read","tool_input":{"file_path":"/"},"cwd":"'"$WORK"'"}' | "$NODE" ${HOOK_FLAGS} "$GUARD" "$WORK" >/dev/null 2>&1
hook_status=$?
set -e
if [ "$hook_status" -ne 2 ]; then
  echo "pai-code: the hook did not block a test read (exit $hook_status). Not starting." >&2
  exit 1
fi
MODEL=$("$NODE" -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).model)' "$CONFIG_DIR/pai-code.json")
EFFORT=$("$NODE" -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).effort)' "$CONFIG_DIR/pai-code.json")
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN
export CLAUDE_CONFIG_DIR="$CONFIG_DIR"
exec claude --setting-sources user --model "$MODEL" --effort "$EFFORT" "$@"
`;
}

function makeFolder(path: string): void {
	mkdirSync(path, { recursive: true, mode: 0o700 });
	chmodSync(path, 0o700);
}

function writePrivate(path: string, content: string, mode: number): void {
	writeFileSync(path, content, { mode });
	chmodSync(path, mode);
}

/** Claude Code's state file in the config folder. The login is kept there, so the file is merged, never replaced. */
export function claudeStatePath(roots: Roots): string {
	return join(configDir(roots), ".claude.json");
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStateObject(path: string): Record<string, unknown> {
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
 * Marks the first-run setup done, and the trust dialog accepted for ~/AI_Work/private-ai, in Claude Code's state file, so a
 * new config folder doesn't ask them again. Every other key stays, the login included. A file that is not a JSON object
 * throws before anything is written.
 */
export function seedClaudeState(roots: Roots): void {
	const path = claudeStatePath(roots);
	const state: Record<string, unknown> = existsSync(path) ? readStateObject(path) : {};
	const folder = join(roots.aiWork, CONFIG.folders.codingProject);
	const projects: Record<string, unknown> = isObject(state.projects) ? state.projects : {};
	const existing = projects[folder];
	const project = isObject(existing) ? existing : {};
	const seeded = {
		...state,
		hasCompletedOnboarding: true,
		projects: { ...projects, [folder]: { ...project, hasTrustDialogAccepted: true } },
	};
	writePrivate(path, `${JSON.stringify(seeded, null, 2)}\n`, 0o600);
}

/** Writes the configuration and the state file. */
export function writeConfig(roots: Roots): void {
	const dir = configDir(roots);
	for (const folder of [roots.privateDir, join(roots.privateDir, CONFIG.folders.config), dir, join(dir, "hooks"), join(dir, "bin")]) {
		makeFolder(folder);
	}
	makeFolder(join(roots.privateDir, CONFIG.folders.data));
	seedClaudeState(roots);

	writePrivate(join(dir, "settings.json"), `${JSON.stringify(buildSettings(roots), null, 2)}\n`, 0o600);
	writePrivate(guardPath(roots), readFileSync(roots.hookSource, "utf8"), 0o600);
	writePrivate(join(dir, "hooks", "package.json"), '{ "type": "module" }\n', 0o600);
	writePrivate(join(dir, "pai-code.json"), `${JSON.stringify(roots.paiCode, null, 2)}\n`, 0o600);
	writePrivate(join(dir, "bin", "pai-code"), paiCodeScript(roots), 0o700);
}

/** The Claude Code settings in config.json: pai-code's model and effort, and the tool folders, relative to your home folder. */
export function readSetupConfig(config: unknown): { paiCode: { model: string; effort: string }; toolFolders: string[] } {
	const section = (config as { claudeCode?: { paiCode?: unknown; toolFolders?: unknown } }).claudeCode;
	const paiCode = section?.paiCode as Record<string, unknown> | undefined;
	const folders = section?.toolFolders;
	if (typeof paiCode?.model !== "string" || typeof paiCode.effort !== "string") {
		throw new Error("config.json must name claudeCode.paiCode.model and claudeCode.paiCode.effort");
	}
	if (!Array.isArray(folders) || !folders.every((folder) => typeof folder === "string" && !folder.includes(".."))) {
		throw new Error("config.json must list claudeCode.toolFolders as plain names");
	}
	return { paiCode: { model: paiCode.model, effort: paiCode.effort }, toolFolders: folders as string[] };
}

/** The guard hook that writeConfig copies into your private folder. */
export const HOOK_SOURCE = fileURLToPath(new URL("./guard-hook.ts", import.meta.url));
