/**
 * The empty working folder of each Claude step. Claude Code sends its path to Anthropic (ADR 29), so the folder must stay
 * outside your home folder: a path under ~ would put your user name in every request. The steps root is one fixed folder
 * (config.json), and it holds only these empty folders.
 */
import { mkdtempSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { privateFolder } from "../store/files.ts";

/** True when the path is the folder itself or lies inside it. */
function insideHome(home: string, path: string): boolean {
	const rel = relative(home, path);
	return rel === "" || (!isAbsolute(rel) && rel.split(sep)[0] !== "..");
}

/** The steps root, when it is an absolute path outside your home folder. Throws otherwise. */
export function checkStepsRoot(root: string, home: string): string {
	if (!isAbsolute(root)) throw new Error("the Claude steps folder must be an absolute path");
	if (insideHome(home, root)) throw new Error("the Claude steps folder must be outside your home folder (ADR 29)");
	return root;
}

/** A new empty folder for one step, in the steps root (created private if it is missing). */
export function newStepFolder(root: string, home: string): string {
	checkStepsRoot(root, home);
	privateFolder(root);
	return mkdtempSync(join(root, "step-"));
}
