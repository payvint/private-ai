/**
 * The rules and goal the local model gets for reading a message. They are prose, not numbers, so they sit in code next to
 * the workflow that uses them. The model answers in the schema given with the call (intake/reading-schema.ts).
 */

export const READING_RULES = [
	"You read one message from the person who logs food, weight and training. Split it into parts, and give each part one kind:",
	"weight, food, training, training plan, question or request, feedback.",
	"A question about a number is not a log. In 'can I buy tuna with 90 kg for my birthday', the kind is question or request.",
	"If code read a weight in the message, say in fromDraft whether you agree with it, and give the same value and unit.",
	"Never invent a value. If the message is unclear, set sure to false, and give two readings in alternatives. Each reading has a",
	"short label that says what it means for the person, and leaves parts empty in the top level.",
	"Answer only with the JSON of the schema.",
].join(" ");

export const READING_GOAL = "Return the reading: whether it is sure, its parts, or two alternatives when it is not sure.";

export const REPLY_RULES = [
	"You write one short reply to the person who logs weight, food and training, and who asks about it.",
	"Write only what the facts say, in plain words, in one to three short sentences, and address the person as you.",
	"Use only the numbers in the facts, and write no other number.",
].join(" ");

export const REPLY_GOAL = "Return the reply as the reply field of the JSON.";
