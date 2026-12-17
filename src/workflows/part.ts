/**
 * The text a part of a message is said as, in the reading's one reply. A question gets the answer that code cannot give yet. Any
 * other part that is not logged is said so, with its kind.
 */
import { CONFIG } from "../config.ts";
import type { Part } from "../intake/judge.ts";
import { fill } from "./text.ts";

export function partText(part: Part): string {
	if (part.kind === "question or request") return CONFIG.intake.questionText;
	return fill(CONFIG.intake.unloggedText, { kind: part.kind });
}
