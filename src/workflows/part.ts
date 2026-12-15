/**
 * The part workflow (architecture, section 11): one part of a message, which becomes its own task and replies to the message
 * it came from. Ticket 12 only acknowledges a part; the weight workflow (ticket 13) and the others give it a real answer.
 */
import { CONFIG } from "../config.ts";
import type { Kind, PhaseContext } from "../core/runtime/types.ts";
import type { Part } from "../intake/judge.ts";
import type { Bound } from "./bound.ts";
import { say, type Message, type WorkflowDeps } from "./deps.ts";

export interface PartInput extends Message {
	part: Part;
	bound?: Bound;
}

/** The text a part's reply says: the kind of the part, in the words config.json gives. */
export function partText(part: Part): string {
	return CONFIG.intake.partText.replace("{kind}", part.kind);
}

export function partKind(deps: WorkflowDeps): Kind {
	return {
		name: "part",
		version: 1,
		first: "reply",
		phases: {
			reply: async (context: PhaseContext) => {
				const input = context.input as PartInput;
				await say(deps, context.task, input, partText(input.part));
				return { move: "finish", result: input.part.kind };
			},
		},
	};
}
