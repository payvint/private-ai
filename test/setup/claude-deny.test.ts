import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scratchFolder } from "../helpers.ts";
import { offerClaudeDeny } from "../../src/setup/claude-deny.ts";

let home: { path: string; remove: () => void };
let privateDir: string;
let settings: string;
const RULE = () => `Read(//${privateDir.replace(/^\//, "")}/**)`;

beforeEach(() => {
	home = scratchFolder("private-ai-deny-");
	privateDir = join(home.path, "PrivateAI");
	settings = join(home.path, ".claude", "settings.json");
});

afterEach(() => {
	home.remove();
});

const offer = (apply: boolean) => offerClaudeDeny({ home: home.path, privateDir, apply });
const writeSettings = (text: string) => {
	mkdirSync(join(home.path, ".claude"), { recursive: true });
	writeFileSync(settings, text);
	// The mode is set here, not by the create call, because a umask would change it (022 or 077).
	chmodSync(settings, 0o644);
};

describe("offerClaudeDeny", () => {
	it("only prints the rule when it is not asked to apply it, and creates nothing", () => {
		const lines = offer(false);
		expect(lines.join("\n")).toContain(RULE());
		expect(existsSync(join(home.path, ".claude"))).toBe(false);
	});

	it("creates the file with the rule, mode 0600, when there is none", () => {
		offer(true);
		expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ permissions: { deny: [RULE()] } });
		expect(statSync(settings).mode & 0o777).toBe(0o600);
	});

	it("keeps every other key and rule of an existing file, and keeps its mode", () => {
		writeSettings(JSON.stringify({ theme: "dark", permissions: { allow: ["Bash(git status)"], deny: ["Bash(rm -rf /)"] } }));
		offer(true);
		expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({
			theme: "dark",
			permissions: { allow: ["Bash(git status)"], deny: ["Bash(rm -rf /)", RULE()] },
		});
		expect(statSync(settings).mode & 0o777).toBe(0o644);
	});

	it("says the rule is already there, and writes nothing more", () => {
		writeSettings(JSON.stringify({ permissions: { deny: [RULE()] } }));
		const before = readFileSync(settings, "utf8");
		expect(offer(true)).toEqual(["usual settings: the deny rule is already there"]);
		expect(readFileSync(settings, "utf8")).toBe(before);
	});

	it("refuses a file that is not valid JSON, and changes nothing", () => {
		writeSettings("{ not json");
		expect(() => offer(true)).toThrow("not valid JSON");
		expect(readFileSync(settings, "utf8")).toBe("{ not json");
	});

	it("refuses a file whose top level is a list", () => {
		writeSettings("[]");
		expect(() => offer(true)).toThrow("must hold a JSON object");
	});

	it("refuses permissions that are not an object", () => {
		writeSettings(JSON.stringify({ permissions: ["Read"] }));
		expect(() => offer(true)).toThrow("permissions must be an object");
	});

	it("refuses a deny list that is not a list", () => {
		writeSettings(JSON.stringify({ permissions: { deny: "Read" } }));
		expect(() => offer(true)).toThrow("permissions.deny must be a list");
	});
});
