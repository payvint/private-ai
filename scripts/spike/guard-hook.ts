/**
 * Ticket 03: the PreToolUse hook for Claude Code sessions started with `pai-code` (architecture section 2, ADR 4). It allows a
 * file tool call only when its path is inside ~/AI_Work, after following symlinks. The setup script copies this file into
 * ~/PrivateAI, so a coding session can't change what runs. It fails closed: any failure exits 2, which blocks the call.
 *
 * It is one self-contained file: it imports nothing from the repo.
 */
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The path parameter of each tool the hook checks. Grep and Glob search the working folder when they are given no path. */
const PATH_PARAM: Record<string, string> = {
	Read: "file_path",
	Edit: "file_path",
	Write: "file_path",
	MultiEdit: "file_path",
	NotebookEdit: "notebook_path",
	Grep: "path",
	Glob: "path",
};

export type Verdict = { allowed: true } | { allowed: false; reason: string };

const refuse = (reason: string): Verdict => ({ allowed: false, reason });

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDanglingLink(path: string): boolean {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
}

/**
 * The real path of a file or folder. A path that doesn't exist yet (a new file) gets the real path of its nearest existing
 * folder. A dangling symbolic link, or any error other than "does not exist", throws, so the call is refused.
 */
export function realPath(path: string): string {
	try {
		return realpathSync(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT" || isDanglingLink(path)) throw error;
		const parent = dirname(path);
		return parent === path ? path : join(realPath(parent), basename(path));
	}
}

/** True when the path is the root itself or lies inside it. `~/AI_Work-evil` is not inside `~/AI_Work`. */
export function isInside(root: string, path: string): boolean {
	const rel = relative(root, path);
	return rel === "" || (!isAbsolute(rel) && rel.split(sep)[0] !== "..");
}

function expandHome(path: string): string {
	return path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;
}

/** Decides one hook payload. `workRoot` is the absolute path of ~/AI_Work. Anything unexpected is refused. */
export function decide(payload: unknown, workRoot: string): Verdict {
	if (!isRecord(payload) || typeof payload.tool_name !== "string" || !isRecord(payload.tool_input)) {
		return refuse("the hook input has an unexpected shape");
	}
	const cwd = payload.cwd;
	if (typeof cwd !== "string" || !isAbsolute(cwd)) return refuse("the hook input has no absolute working folder");

	const tool = payload.tool_name;
	if (!Object.hasOwn(PATH_PARAM, tool)) return refuse(`no path check for ${tool}`);
	const input = payload.tool_input;

	const pattern = input.pattern;
	if (tool === "Glob" && typeof pattern === "string" && (pattern.includes("..") || /^[/~]/.test(pattern))) {
		return refuse("a Glob pattern may not leave its folder");
	}

	let raw = input[PATH_PARAM[tool] ?? ""];
	if (raw === undefined && (tool === "Grep" || tool === "Glob")) raw = cwd;
	if (typeof raw !== "string" || raw === "") return refuse(`${tool} has no path`);
	if (raw.split(/[\\/]/).includes("..")) return refuse(`${tool} refused: a path with .. is not allowed`);

	const target = realPath(resolve(cwd, expandHome(raw)));
	if (!isInside(realPath(workRoot), target)) return refuse(`${tool} refused: ${raw} is outside ~/AI_Work`);
	return { allowed: true };
}

function run(argv: readonly string[], stdin: string): number {
	const workRoot = argv[0];
	if (workRoot === undefined || !isAbsolute(workRoot)) {
		process.stderr.write("private-ai: the hook was started without the ~/AI_Work folder\n");
		return 2;
	}
	const verdict = decide(JSON.parse(stdin) as unknown, workRoot);
	if (verdict.allowed) return 0;
	process.stderr.write(`private-ai: ${verdict.reason}\n`);
	return 2;
}

/** True when this file is the program Node was started with. Real paths are compared, since Node loads symlinks as their targets. */
function isEntry(): boolean {
	try {
		return realpathSync(process.argv[1] ?? "") === fileURLToPath(import.meta.url);
	} catch {
		return false;
	}
}

if (isEntry()) {
	try {
		process.exitCode = run(process.argv.slice(2), readFileSync(0, "utf8"));
	} catch {
		process.stderr.write("private-ai: the hook failed, so the call is blocked\n");
		process.exitCode = 2;
	}
}
