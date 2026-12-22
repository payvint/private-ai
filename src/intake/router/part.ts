/**
 * The text a part of a message is said as, in the reading's one reply. Any part of a kind that is not logged is said so, with its kind.
 */
import { CONFIG } from "../../config.ts";
import type { Part } from "./schema.ts";
import { fill } from "../../workflows/core/text.ts";

export function partText(part: Part): string {
	if (part.kind === "question or request") return CONFIG.intake.questionText;
	return fill(CONFIG.intake.unloggedText, { kind: part.kind });
}
