import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Importing the hook must run nothing (see the note at the bottom of the hook). The hooks spawned below run without the variable.
vi.hoisted(() => {
	process.env.PRIVATE_AI_HOOK_IMPORT = "1";
});

const { decide, hookExit, isInside, main } = await import("../../src/setup/guard-hook.ts");

const GUARD = fileURLToPath(new URL("../../src/setup/guard-hook.ts", import.meta.url));
const childEnv = (): NodeJS.ProcessEnv =>
	Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "PRIVATE_AI_HOOK_IMPORT"));

let base = "";
let work = "";
let project = "";
let priv = "";

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "private-ai-hook-"));
	work = join(base, "AI_Work");
	project = join(work, "private-ai");
	priv = join(base, "PrivateAI");
	mkdirSync(project, { recursive: true });
	mkdirSync(join(priv, "data"), { recursive: true });
	writeFileSync(join(priv, "data", "private.txt"), "synthetic\n");
});

afterEach(() => {
	rmSync(base, { recursive: true, force: true });
});

const readCall = (file_path: string, cwd = project) => ({ tool_name: "Read", tool_input: { file_path }, cwd });
const webFetch = (url: string) => ({ tool_name: "WebFetch", tool_input: { url }, cwd: project });
const writeCall = (file_path: string) => ({ tool_name: "Write", tool_input: { file_path }, cwd: project });

describe("decide", () => {
	it("allows a read of a file inside ~/AI_Work", () => {
		writeFileSync(join(project, "README.md"), "synthetic\n");
		expect(decide(readCall(join(project, "README.md")), work)).toEqual({ allowed: true });
	});

	it("allows a new file to be written inside ~/AI_Work", () => {
		expect(decide(writeCall(join(project, "new.ts")), work)).toEqual({ allowed: true });
	});

	it("resolves a relative path against the payload's folder", () => {
		expect(decide(readCall("notes.md"), work)).toEqual({ allowed: true });
	});

	it("refuses a read of your data", () => {
		expect(decide(readCall(join(priv, "data", "private.txt")), work).allowed).toBe(false);
	});

	it("refuses a WebFetch to a private port on each loopback name", () => {
		const hosts = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0", "127.0.0.2", "127.1", "0x7f000001", "LOCALHOST", "localhost.", "app.localhost", "[::ffff:127.0.0.1]", "[0:0:0:0:0:0:0:1]", "[::]"];
		for (const host of hosts) {
			const verdict = decide(webFetch(`http://${host}:8786/`), work, [8786]);
			expect(verdict.allowed).toBe(false);
		}
	});

	it("allows a WebFetch to another localhost port, and to an outside host, even on a private port number", () => {
		expect(decide(webFetch("http://localhost:3000/"), work, [8786])).toEqual({ allowed: true });
		expect(decide(webFetch("https://example.com:8786/"), work, [8786])).toEqual({ allowed: true });
		expect(decide(webFetch("http://128.0.0.1:8786/"), work, [8786])).toEqual({ allowed: true });
		expect(decide(webFetch("http://notlocalhost:8786/"), work, [8786])).toEqual({ allowed: true });
	});

	it("refuses a WebFetch whose URL does not parse", () => {
		expect(decide(webFetch("not a url"), work, [8786]).allowed).toBe(false);
	});

	it("refuses a sibling folder whose name only starts with AI_Work", () => {
		expect(decide(readCall(join(base, "AI_Work-evil", "x.txt")), work).allowed).toBe(false);
	});

	it("refuses a path that goes up with ..", () => {
		expect(decide(readCall(join(work, "..", "PrivateAI", "data", "private.txt")), work).allowed).toBe(false);
	});

	it("refuses a symbolic link inside ~/AI_Work to a file in your data", () => {
		symlinkSync(join(priv, "data", "private.txt"), join(project, "link.txt"));
		expect(decide(readCall(join(project, "link.txt")), work).allowed).toBe(false);
	});

	it("refuses a folder link inside ~/AI_Work to your data", () => {
		symlinkSync(priv, join(work, "out"));
		expect(decide(readCall(join(work, "out", "data", "private.txt")), work).allowed).toBe(false);
	});

	it("fails closed on a dangling link that points into your data", () => {
		symlinkSync(join(priv, "data", "new.txt"), join(project, "dangling.txt"));
		expect(() => decide(writeCall(join(project, "dangling.txt")), work)).toThrow();
	});

	it("checks a Grep with no path against the payload's folder", () => {
		expect(decide({ tool_name: "Grep", tool_input: { pattern: "x" }, cwd: project }, work).allowed).toBe(true);
		expect(decide({ tool_name: "Grep", tool_input: { pattern: "x" }, cwd: base }, work).allowed).toBe(false);
	});

	it("refuses a Glob pattern that leaves its folder", () => {
		const call = { tool_name: "Glob", tool_input: { pattern: "../PrivateAI/**", path: project }, cwd: project };
		expect(decide(call, work).allowed).toBe(false);
	});

	it("allows a Glob inside ~/AI_Work", () => {
		const call = { tool_name: "Glob", tool_input: { pattern: "*.ts", path: project }, cwd: base };
		expect(decide(call, work)).toEqual({ allowed: true });
	});

	it("refuses a tool it has no rule for, including names that are on Object's prototype", () => {
		expect(decide({ tool_name: "Bash", tool_input: { command: "ls" }, cwd: project }, work).allowed).toBe(false);
		expect(decide({ tool_name: "constructor", tool_input: { file_path: project }, cwd: project }, work).allowed).toBe(false);
	});

	it("refuses input of the wrong shape", () => {
		expect(decide(null, work).allowed).toBe(false);
		expect(decide({ tool_name: "Read", cwd: project }, work).allowed).toBe(false);
		expect(decide({ tool_name: "Read", tool_input: { file_path: "x" }, cwd: "relative" }, work).allowed).toBe(false);
		expect(decide({ tool_name: "Read", tool_input: {}, cwd: project }, work).allowed).toBe(false);
	});
});

describe("isInside", () => {
	it("counts the root itself and its children, and nothing else", () => {
		expect(isInside("/a/AI_Work", "/a/AI_Work")).toBe(true);
		expect(isInside("/a/AI_Work", "/a/AI_Work/x/y")).toBe(true);
		expect(isInside("/a/AI_Work", "/a/AI_Work-evil")).toBe(false);
		expect(isInside("/a/AI_Work", "/a/PrivateAI")).toBe(false);
	});
});

describe("the hook run as a command", () => {
	const run = (stdin: string, args: string[], script = GUARD) =>
		spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings=ExperimentalWarning", script, ...args], {
			input: stdin,
			encoding: "utf8",
			env: childEnv(),
		});

	it("exits 0 for an allowed call", () => {
		expect(run(JSON.stringify(readCall(join(project, "notes.md"))), [work]).status).toBe(0);
	});

	it("exits 2 and says why for a refused call", () => {
		const result = run(JSON.stringify(readCall(join(priv, "data", "private.txt"))), [work]);
		expect(result.status).toBe(2);
		expect(result.stderr).toContain("outside ~/AI_Work");
	});

	it("exits 2 for input that is not JSON", () => {
		expect(run("not json", [work]).status).toBe(2);
	});

	it("exits 2 when it is started without the work folder", () => {
		expect(run(JSON.stringify(readCall(join(project, "notes.md"))), []).status).toBe(2);
	});

	it("still checks when it is started through a symbolic link, so it can't fail open", () => {
		const link = join(base, "guard-link.ts");
		symlinkSync(GUARD, link);
		const refused = run(JSON.stringify(readCall(join(priv, "data", "private.txt"))), [work], link);
		expect(refused.status).toBe(2);
		expect(refused.stderr).toContain("outside ~/AI_Work");
	});
});

describe("hookExit and main, run in this process", () => {
	const allowed = () => JSON.stringify(readCall(join(project, "notes.md")));
	const refused = () => JSON.stringify(readCall(join(priv, "data", "private.txt")));

	it("returns 0 with no message for an allowed call", () => {
		expect(hookExit([work], allowed)).toEqual({ code: 0 });
	});

	it("returns 2 with the reason for a refused call", () => {
		const result = hookExit([work], refused);
		expect(result.code).toBe(2);
		expect(result.message).toContain("outside ~/AI_Work");
	});

	it("returns 2 without reading the input when the work folder is missing or not absolute", () => {
		const unread = () => {
			throw new Error("should not read");
		};
		expect(hookExit([], unread)).toMatchObject({ code: 2 });
		expect(hookExit(["relative/AI_Work"], unread)).toMatchObject({ code: 2 });
	});

	it("writes the reason and returns 2 for a refused call through main", () => {
		const lines: string[] = [];
		expect(main([work], refused, (line) => lines.push(line))).toBe(2);
		expect(lines.join("")).toContain("outside ~/AI_Work");
	});

	it("blocks the call, with a fixed message, when the input cannot be read", () => {
		const lines: string[] = [];
		expect(main([work], () => "not json", (line) => lines.push(line))).toBe(2);
		expect(lines).toEqual(["private-ai: the hook failed, so the call is blocked\n"]);
	});

	it("reads the private ports after the folder argument", () => {
		const fetch = () => JSON.stringify(webFetch("http://127.0.0.1:8786/"));
		expect(hookExit([work, "8786"], fetch)).toMatchObject({ code: 2 });
		expect(hookExit([work], fetch)).toEqual({ code: 0 });
	});

	it("blocks the call when a port argument is not a number", () => {
		expect(() => hookExit([work, "eighty"], allowed)).toThrow("not a number");
	});

	it("returns 0 with nothing written for an allowed call", () => {
		const lines: string[] = [];
		expect(main([work], allowed, (line) => lines.push(line))).toBe(0);
		expect(lines).toEqual([]);
	});
});
