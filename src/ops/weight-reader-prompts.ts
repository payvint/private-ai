/**
 * The rules and goal the local model gets to read a message about your weight (ticket 50). They are prose, so they sit in code next
 * to the op that uses them. The model answers in the schema given with the call (intake/weight-schema.ts).
 */

export const READER_RULES = [
	"You read one message from a personal weight log. Return only the JSON of the schema: a list of actions on the person's weights.",
	"The context lists the person's current weights, numbered, and the recent messages of the chat. Use the numbers only as they are listed.",
	"1. log: the message gives a new body weight for the person. Give value, a number copied from the message, and unit when the message writes one.",
	"2. change: the message says a listed weight was another number, such as 'no, 72.0'. Give record (its number in the list) and value, copied from the message.",
	"3. remove: the message says a listed weight was not the person's own, such as 'that wasn't me'. Give record.",
	"4. none: the message is not about the person's body weight, such as a meal, a training weight or a question.",
	"5. quote is the exact words the action is based on: from the part of the message about the weight, or from one of the person's earlier messages in the context, such as when they answer 'yes' to a question. Never invent words or a number.",
	"6. At most one log, change or remove per message.",
	"Each message is yours to read in the context of the recent messages. A weight the code hints mark as not the person's own is not a log.",
].join("\n");

export const READER_GOAL = "Return actions: a list of log, change, remove or none, each with its quote, and record and value where the action needs them.";
