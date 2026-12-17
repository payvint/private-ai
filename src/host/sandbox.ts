/**
 * The service's macOS sandbox profile (architecture, section 2). sandbox-exec reads it, and the last rule that matches
 * wins: the service may write nowhere in ~/AI_Work except the outbox, and may not change its own profile or its launchd
 * entry. Every path must be absolute and already resolved (realpath), or a rule can miss the file it means.
 */

export interface ProfilePaths {
	/** Your AI_Work folder, which the service may not write into. */
	aiWork: string;
	/** The only place in AI_Work the service may write. It sits inside AI_Work, so its allow comes after the deny. */
	outbox: string;
	/** The Claude steps root, outside AI_Work, where each step's empty folder is made. */
	claudeSteps: string;
	/** Files the service may not change, such as its own profile and its launchd entry. */
	guarded: string[];
}

/** A path as a quoted SBPL string. A quote, a backslash or a line break would change the rule, so they are refused. */
export function sbplString(path: string): string {
	if (!path.startsWith("/")) throw new Error("sandbox paths must be absolute");
	if (/["\\\n]/.test(path)) throw new Error("sandbox paths cannot hold a quote, a backslash or a line break");
	return `"${path}"`;
}

export function renderProfile(paths: ProfilePaths): string {
	return [
		"(version 1)",
		"(allow default)",
		`(deny file-write* (subpath ${sbplString(paths.aiWork)}))`,
		`(allow file-write* (subpath ${sbplString(paths.outbox)}))`,
		`(allow file-write* (subpath ${sbplString(paths.claudeSteps)}))`,
		...paths.guarded.map((path) => `(deny file-write* (literal ${sbplString(path)}))`),
		"",
	].join("\n");
}
