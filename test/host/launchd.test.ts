import { describe, expect, it } from "vitest";
import { renderAgent } from "../../src/host/launchd.ts";

const spec = {
	label: "ai.private-ai.spike",
	program: ["/usr/bin/sandbox-exec", "-f", "/tmp/host.sb", "/opt/homebrew/bin/node"],
	workingDirectory: "/tmp/work",
	logDirectory: "/tmp/logs",
	environment: { PRIVATE_AI_ROOT: "/tmp/a&b<c>" },
};

describe("renderAgent", () => {
	it("keeps the host alive, starts it at login and sets its log files", () => {
		const xml = renderAgent(spec);
		expect(xml).toContain("<key>Label</key>\n\t<string>ai.private-ai.spike</string>");
		expect(xml).toContain("<key>RunAtLoad</key>\n\t<true/>");
		expect(xml).toContain("<key>KeepAlive</key>\n\t<true/>");
		expect(xml).toContain("<key>ThrottleInterval</key>\n\t<integer>5</integer>");
		expect(xml).toContain("<key>StandardOutPath</key>\n\t<string>/tmp/logs/host.log</string>");
		expect(xml).toContain("<key>StandardErrorPath</key>\n\t<string>/tmp/logs/host.log</string>");
		expect(xml).toContain("<key>WorkingDirectory</key>\n\t<string>/tmp/work</string>");
	});

	it("lists the program parts in order, and escapes values", () => {
		const xml = renderAgent(spec);
		const order = ["/usr/bin/sandbox-exec", "-f", "/tmp/host.sb", "/opt/homebrew/bin/node"].map((part) =>
			xml.indexOf(`<string>${part}</string>`),
		);
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(xml).toContain("<string>/tmp/a&amp;b&lt;c&gt;</string>");
	});

	it("escapes quotes in environment values too", () => {
		const xml = renderAgent({ ...spec, environment: { K: 'say "hi"' } });
		expect(xml).toContain("<string>say &quot;hi&quot;</string>");
	});

	it("refuses a label that launchd would reject, and an empty program", () => {
		expect(() => renderAgent({ ...spec, label: "Bad Label" })).toThrow("lowercase");
		expect(() => renderAgent({ ...spec, program: [] })).toThrow("at least one part");
	});
});
