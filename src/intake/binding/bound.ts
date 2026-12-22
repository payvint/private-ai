/**
 * What the binding rules decided about a message, as the reading and its parts carry it. It is code's fact, never a model's.
 */
export interface Bound {
	/** The binding rule that matched: "reply" (a reply to a task that is not amended), "command", or "read" when none did. */
	rule: "reply" | "command" | "read";
	/** The command the message started with, for the command rule. */
	command?: string;
}
