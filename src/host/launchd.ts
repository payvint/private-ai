/**
 * The service's launchd entry (architecture, section 3): a user agent that starts the host at login, restarts it when
 * it exits, and runs it under the sandbox profile. launchd has no PATH, so the program is given by absolute path.
 */
import { CONFIG } from "../config.ts";

export interface AgentSpec {
	/** A reverse-DNS label, such as ai.private-ai.host. */
	label: string;
	/** The command and its arguments, each an absolute path or a plain word. */
	program: string[];
	workingDirectory: string;
	/** Where the host's output goes: a folder only you can read. */
	logDirectory: string;
	environment: Record<string, string>;
}

const LABEL = /^[a-z0-9][a-z0-9.-]*$/;

function xml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function strings(values: string[]): string {
	return values.map((value) => `\t\t<string>${xml(value)}</string>`).join("\n");
}

function dict(values: Record<string, string>): string {
	return Object.entries(values)
		.map(([key, value]) => `\t\t<key>${xml(key)}</key>\n\t\t<string>${xml(value)}</string>`)
		.join("\n");
}

export function renderAgent(spec: AgentSpec): string {
	if (!LABEL.test(spec.label)) throw new Error("the launchd label must be lowercase letters, digits, dots and dashes");
	if (spec.program.length === 0) throw new Error("the program needs at least one part");
	const log = `${spec.logDirectory}/host.log`;
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
		'<plist version="1.0">',
		"<dict>",
		`\t<key>Label</key>\n\t<string>${xml(spec.label)}</string>`,
		`\t<key>ProgramArguments</key>\n\t<array>\n${strings(spec.program)}\n\t</array>`,
		`\t<key>WorkingDirectory</key>\n\t<string>${xml(spec.workingDirectory)}</string>`,
		"\t<key>RunAtLoad</key>\n\t<true/>",
		"\t<key>KeepAlive</key>\n\t<true/>",
		`\t<key>ThrottleInterval</key>\n\t<integer>${CONFIG.launchd.throttleSeconds}</integer>`,
		`\t<key>EnvironmentVariables</key>\n\t<dict>\n${dict(spec.environment)}\n\t</dict>`,
		`\t<key>StandardOutPath</key>\n\t<string>${xml(log)}</string>`,
		`\t<key>StandardErrorPath</key>\n\t<string>${xml(log)}</string>`,
		"</dict>",
		"</plist>",
		"",
	].join("\n");
}
