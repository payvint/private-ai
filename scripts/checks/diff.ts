/**
 * Changed lines, from `git diff --unified=0` (ADR 22): the files and the lines of the new version that a change adds or
 * edits. Mutation testing runs on the changed files of the critical core.
 */

/** New-side line numbers per file, from a unified diff with no context lines. Deleted files are left out. */
export function changedLines(diff: string): Map<string, Set<number>> {
	const changed = new Map<string, Set<number>>();
	let current: Set<number> | undefined;
	for (const line of diff.split("\n")) {
		if (line.startsWith("+++ ")) {
			const path = line.slice(4).trim();
			current = path === "/dev/null" ? undefined : lineSet(changed, path.replace(/^b\//u, ""));
			continue;
		}
		const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u.exec(line);
		if (!hunk || !current) continue;
		const start = Number(hunk[1]);
		const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
		for (let n = start; n < start + count; n += 1) current.add(n);
	}
	return changed;
}

function lineSet(changed: Map<string, Set<number>>, path: string): Set<number> {
	const existing = changed.get(path);
	if (existing) return existing;
	const created = new Set<number>();
	changed.set(path, created);
	return created;
}

/** Every line of a new file counts as changed. */
export function addWholeFile(changed: Map<string, Set<number>>, path: string, lineCount: number): void {
	const lines = lineSet(changed, path);
	for (let n = 1; n <= lineCount; n += 1) lines.add(n);
}

/** Whether a path matches one of the include patterns: `dir/**\/*.ts` style globs with `*` and `**`. */
export function matchesInclude(path: string, patterns: readonly string[]): boolean {
	return patterns.some((pattern) => globRegExp(pattern).test(path));
}

export function globRegExp(pattern: string): RegExp {
	let source = "";
	for (let i = 0; i < pattern.length; i += 1) {
		const char = pattern[i] as string;
		if (char === "*" && pattern[i + 1] === "*") {
			// `**/` matches any number of directories, none included.
			source += pattern[i + 2] === "/" ? "(?:.*/)?" : ".*";
			i += pattern[i + 2] === "/" ? 2 : 1;
		} else if (char === "*") source += "[^/]*";
		else source += char.replace(/[.+?^${}()|[\]\\]/gu, "\\$&");
	}
	return new RegExp(`^${source}$`, "u");
}
