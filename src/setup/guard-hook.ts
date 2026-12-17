/**
 * The PreToolUse hook for Claude Code sessions started with `pai-code`. It allows a
 * file tool call only when its path is inside ~/AI_Work, after following symlinks. The setup script copies this file into
 * ~/PrivateAI, so a coding session can't change what runs. It fails closed: any failure exits 2, which blocks the call.
 *
 * It is one self-contained file: it imports nothing from the repo.
 */
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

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

interface Call {
	tool: string;
	input: Record<string, unknown>;
	cwd: string;
}

/** The call in the payload, or the verdict that refuses it because it is not a call the hook can check. */
function callOf(payload: unknown): { call: Call } | { verdict: Verdict } {
	if (!isRecord(payload) || typeof payload.tool_name !== "string" || !isRecord(payload.tool_input)) {
		return { verdict: refuse("the hook input has an unexpected shape") };
	}
	const cwd = payload.cwd;
	if (typeof cwd !== "string" || !isAbsolute(cwd)) return { verdict: refuse("the hook input has no absolute working folder") };
	if (!Object.hasOwn(PATH_PARAM, payload.tool_name)) return { verdict: refuse(`no path check for ${payload.tool_name}`) };
	return { call: { tool: payload.tool_name, input: payload.tool_input, cwd } };
}

/** A Glob pattern that could reach outside its folder: a parent step, or an absolute or home-relative start. */
function patternLeaves(call: Call): boolean {
	const pattern = call.input.pattern;
	return call.tool === "Glob" && typeof pattern === "string" && (pattern.includes("..") || /^[/~]/.test(pattern));
}

/** The path the call names. Grep and Glob with no path search the working folder. Undefined when there is no usable path. */
function namedPath(call: Call): string | undefined {
	const raw = call.input[PATH_PARAM[call.tool] ?? ""];
	if (raw === undefined && (call.tool === "Grep" || call.tool === "Glob")) return call.cwd;
	return typeof raw === "string" && raw !== "" ? raw : undefined;
}

/**
 * Whether a URL's host means this Mac: localhost and its subdomains, 127.0.0.0/8, 0.0.0.0, and IPv6 loopback, unspecified
 * and IPv4-mapped loopback. The URL parser already writes other forms (127.1, 0x7f000001, [0:0::1]) in one of these. A
 * name that only DNS resolves to this Mac is not caught here (U).
 */
export function isLoopback(hostname: string): boolean {
	const host = hostname.replace(/\.$/, "");
	if (host === "localhost" || host.endsWith(".localhost")) return true;
	if (/^127\.\d+\.\d+\.\d+$/.test(host) || host === "0.0.0.0") return true;
	return host === "[::1]" || host === "[::]" || host.startsWith("[::ffff:7f") || host.startsWith("[::ffff:127.");
}

/** A WebFetch may go anywhere except a private port on this Mac. An unreadable URL is refused. */
function fetchVerdict(payload: Record<string, unknown>, privatePorts: readonly number[]): Verdict {
	const input = isRecord(payload.tool_input) ? payload.tool_input : {};
	const url = typeof input.url === "string" && URL.canParse(input.url) ? new URL(input.url) : undefined;
	if (url === undefined) return refuse("WebFetch refused: the URL is missing or does not parse");
	const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
	if (isLoopback(url.hostname) && privatePorts.includes(port)) return refuse(`WebFetch refused: port ${port} is private`);
	return { allowed: true };
}

/** Decides one hook payload. `workRoot` is the absolute path of ~/AI_Work. Anything unexpected is refused. */
export function decide(payload: unknown, workRoot: string, privatePorts: readonly number[] = []): Verdict {
	if (isRecord(payload) && payload.tool_name === "WebFetch") return fetchVerdict(payload, privatePorts);
	const parsed = callOf(payload);
	if ("verdict" in parsed) return parsed.verdict;
	const { call } = parsed;
	if (patternLeaves(call)) return refuse("a Glob pattern may not leave its folder");
	const raw = namedPath(call);
	if (raw === undefined) return refuse(`${call.tool} has no path`);
	if (raw.split(/[\\/]/).includes("..")) return refuse(`${call.tool} refused: a path with .. is not allowed`);
	const target = realPath(resolve(call.cwd, expandHome(raw)));
	if (!isInside(realPath(workRoot), target)) return refuse(`${call.tool} refused: ${raw} is outside ~/AI_Work`);
	return { allowed: true };
}

/** The private ports the hook was given after the folder. Anything that is not a port number throws, so the call is blocked. */
function portsOf(args: readonly string[]): number[] {
	return args.map((arg) => {
		if (!/^\d+$/.test(arg)) throw new Error("the hook was given a port that is not a number");
		return Number(arg);
	});
}

/** The exit code for one call, and the line for stderr when it is refused. Any error it doesn't expect is left to the caller. */
export function hookExit(argv: readonly string[], stdin: () => string): { code: number; message?: string } {
	const workRoot = argv[0];
	if (workRoot === undefined || !isAbsolute(workRoot)) {
		return { code: 2, message: "private-ai: the hook was started without the ~/AI_Work folder" };
	}
	const verdict = decide(JSON.parse(stdin()) as unknown, workRoot, portsOf(argv.slice(1)));
	return verdict.allowed ? { code: 0 } : { code: 2, message: `private-ai: ${verdict.reason}` };
}

/** Runs the hook the way Claude does. Any failure blocks the call, so a broken hook can't allow one. */
export function main(argv: readonly string[], stdin: () => string, write: (line: string) => void = (line) => process.stderr.write(line)): number {
	try {
		const result = hookExit(argv, stdin);
		if (result.message !== undefined) write(`${result.message}\n`);
		return result.code;
	} catch {
		write("private-ai: the hook failed, so the call is blocked\n");
		return 2;
	}
}

/*
 * Claude runs this file as the hook. Tests import it with PRIVATE_AI_HOOK_IMPORT=1 set, so importing runs nothing. Otherwise
 * it always runs: a missing or unexpected entry point can't make it allow calls. pai-code unsets the variable as well.
 */
if (process.env.PRIVATE_AI_HOOK_IMPORT !== "1") {
	process.exitCode = main(process.argv.slice(2), () => readFileSync(0, "utf8"));
}
