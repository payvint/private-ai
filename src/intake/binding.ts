/**
 * The binding rules (architecture, section 4; ADR 7). They run in order, and the first that matches wins. This file is
 * pure: the caller reads the facts from the store, so each rule is tested alone. Rule 1, a button press, is handled where
 * the press arrives, and a reply to a question is an answer, also handled there. The one waiting question comes before a
 * recent log task (ticket 43): a typed "no" to "Is this your body weight?" must answer the question, not amend the weight
 * logged a minute before.
 */

export interface BindingFacts {
	/** The tasks the message being replied to belongs to. Empty when the message is not replied to, or is none of ours. */
	replyTasks?: readonly string[];
	/** The command's name, without the slash, when the text starts with one. */
	command?: string;
	/** A log task asked within the window, whose workflow can read further messages. */
	recentLog?: string;
	/** The one question still open and asked within the window, with the task that asked it. */
	waiting?: { question: number; task: string };
}

export type Binding =
	| { rule: "reply"; task: string }
	| { rule: "several"; tasks: readonly string[] }
	| { rule: "command"; command: string }
	| { rule: "recent"; task: string }
	| { rule: "answer"; task: string; question: number }
	| { rule: "read" };

/** The binding of a message. A reply that belongs to several tasks is not guessed at: it is reported as "several". */
export function bind(facts: BindingFacts): Binding {
	const replies = facts.replyTasks ?? [];
	const [only, second] = replies;
	if (second !== undefined) return { rule: "several", tasks: replies };
	if (only !== undefined) return { rule: "reply", task: only };
	if (facts.command !== undefined) return { rule: "command", command: facts.command };
	if (facts.waiting !== undefined) return { rule: "answer", task: facts.waiting.task, question: facts.waiting.question };
	if (facts.recentLog !== undefined) return { rule: "recent", task: facts.recentLog };
	return { rule: "read" };
}
