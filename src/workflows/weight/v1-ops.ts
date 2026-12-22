/**
 * The ops of the first weight plan, weight@1 (ticket 40): store the weight the reading found, then say it. The plan names them; no op
 * decides what runs next. Its helpers, when the message was sent and the message a reply goes to, serve the trend's ops too.
 */
import { CONFIG } from "../../config.ts";
import type { Op } from "../../core/ops.ts";
import type { Unit } from "../../intake/router/schema.ts";
import type { Message, WorkflowDeps } from "../core/deps.ts";
import { fill } from "../core/text.ts";
import { dayWord } from "../../core/day.ts";

/** When the message was sent, from a plan's input. A plan started before ticket 39 has none, so the clock is read instead. */
export function sentAtOf(input: unknown, deps: WorkflowDeps): string {
	return (input as { sentAt?: string }).sentAt ?? deps.now().toISOString();
}

/** The message a plan's input names: where a reply goes. */
export function messageOf(input: unknown): Message {
	const { chatId, messageId } = input as Message;
	return { chatId, messageId };
}

export function op(fields: Omit<Op, "effects"> & { effects?: readonly string[] }): Op {
	return { effects: [], ...fields };
}

/** Stores a weight once per task. Output: the kilograms, as the reply says them. */
export function weightStore(deps: WorkflowDeps): Op {
	return op({
		name: "weight.store",
		label: "storing your weight",
		where: "mac",
		inputs: { value: "private", unit: "private" },
		outputs: { kg: "private" },
		effects: ["storeWeight"],
		run: async (context, inputs) => ({
			kg: context.effects.storeWeight(inputs.value as number, inputs.unit as Unit, sentAtOf(context.input, deps)),
		}),
	});
}

/** Says the stored weight as a reply to your message, and marks the message done. */
export function weightReply(deps: WorkflowDeps): Op {
	return op({
		name: "weight.reply",
		label: "telling you the weight",
		where: "mac",
		inputs: { kg: "private" },
		outputs: {},
		effects: ["reply", "react"],
		run: async (context, inputs) => {
			const message = messageOf(context.input);
			const day = dayWord(sentAtOf(context.input, deps), deps.now(), deps.zone);
			await context.effects.reply(message, fill(CONFIG.weight.storedLine, { kg: String(inputs.kg), day }));
			await context.effects.react(message, CONFIG.telegram.reactions.success);
			return {};
		},
	});
}
