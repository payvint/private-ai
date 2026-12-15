/**
 * What the binding rules decided about a message, as the reading and its parts carry it. It is code's fact, never a model's.
 */
export interface Bound {
	/** The binding rule that matched: "reply", "recent", "command", or "read" when none did. */
	rule: string;
	/** The task the message was bound to, for the reply and recent rules. */
	task?: string;
	/** The command the message started with, for the command rule. */
	command?: string;
}
