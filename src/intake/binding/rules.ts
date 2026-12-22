/**
 * The binding rules (architecture, section 4; ADR 35). They run in order, and the first that matches wins. This file is pure: the
 * caller reads the facts from the store. A reply to a task's message goes to that task, a command goes to its workflow, and every
 * other message is read by the router. Timing does not bind a message: a message sent soon after a log is not joined to it.
 */

export interface BindingFacts {
	/** The tasks the message being replied to belongs to. Empty when the message is not replied to, or is none of ours. */
	replyTasks?: readonly string[];
	/** The command's name, without the slash, when the text starts with one. */
	command?: string;
}

export type Binding =
	| { rule: "reply"; task: string }
	| { rule: "several"; tasks: readonly string[] }
	| { rule: "command"; command: string }
	| { rule: "feedback" }
	| { rule: "read" };

/** The binding of a message. A reply that belongs to several tasks is not guessed at: it is reported as "several". */
export function bind(facts: BindingFacts): Binding {
	// /feedback comes first: a reply that starts with it is feedback on the message it points to, not a correction of its task.
	if (facts.command === "feedback") return { rule: "feedback" };
	const replies = facts.replyTasks ?? [];
	const [only, second] = replies;
	if (second !== undefined) return { rule: "several", tasks: replies };
	if (only !== undefined) return { rule: "reply", task: only };
	if (facts.command !== undefined) return { rule: "command", command: facts.command };
	return { rule: "read" };
}
