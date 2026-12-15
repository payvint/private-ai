/**
 * The weight workflow (architecture, section 11): a fixed plan of two steps. Store the weight, then reply with what was stored.
 * The stored value is in kilograms; a weight in pounds is converted with the factor in config.json.
 */
import { CONFIG } from "../config.ts";
import type { Kind, PhaseContext } from "../core/runtime/types.ts";
import type { Unit } from "../intake/reading-schema.ts";
import { recordWeight } from "../store/weights.ts";
import type { Bound } from "./bound.ts";
import { type Message, say, summarize, type WorkflowDeps } from "./deps.ts";
import { replyFor } from "./reply.ts";
import { fill, formatKg } from "./text.ts";

export interface WeightInput extends Message {
	value: number;
	unit: Unit;
	/** The words of the message the weight came from. The reply may quote them. */
	text: string;
	bound?: Bound;
}

/** A weight in kilograms, from the value and unit the reading gave. */
export function kgOf(value: number, unit: Unit): number {
	return unit === "lb" ? value * CONFIG.weight.kgPerPound : value;
}

/** The lines a close leaves in memory: what was stored, when, and what was replied. */
function summaryOf(kg: string, at: string, reply: string): string {
	return [`Weight logged: ${kg} kg.`, `Measured at: ${at}.`, `Reply: ${reply}`].join("\n");
}

export function weightKind(deps: WorkflowDeps): Kind {
	return {
		name: "weight",
		version: 1,
		first: "store",
		phases: {
			store: async (context: PhaseContext) => {
				const input = context.input as WeightInput;
				recordWeight(deps.db, { task: String(context.task), at: deps.now().toISOString(), kg: kgOf(input.value, input.unit) });
				return { move: "next", to: "reply" };
			},
			reply: async (context: PhaseContext) => {
				const input = context.input as WeightInput;
				const kg = formatKg(kgOf(input.value, input.unit));
				const text = await replyFor(deps, {
					task: context.task,
					workflow: "weight",
					chatId: input.chatId,
					messageId: input.messageId,
					facts: [fill(CONFIG.weight.storedLine, { kg })],
					brief: input.text,
				});
				await say(deps, context.task, input, text);
				summarize(deps, context.task, summaryOf(kg, deps.now().toISOString(), text));
				return { move: "finish", result: "stored" };
			},
		},
	};
}
