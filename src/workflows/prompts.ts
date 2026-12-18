import type { Workflow } from "../intake/reading-schema.ts";
import { WORKFLOWS } from "../intake/reading-schema.ts";

/**
 * The rules and goal the local model gets for routing a message. They are prose, not numbers. The workflows the router can pick
 * come from config (routeRules). The model answers in the schema given with the call (intake/reading-schema.ts).
 */

/** The router's rules: how to split and how to be sure. The workflows come from config, so the rules name none. */
export function routeRules(workflows: readonly Workflow[]): string {
	const lines = [
		"You route one message from a person's chat with their personal assistant to the workflows below. Return only the JSON of the schema.",
		"The message is the text after the line Input:, at the end. Above it are the recent messages of the chat and the open question, if there is one. They are context only.",
		"Return JSON with the fields sure (true or false), parts (a list of objects with kind and text) and alternatives (a list of objects with label and parts, only when sure is false).",
		"1. Split the message into parts. A part is one thing for one workflow. A message that gives two things, such as a meal and a body weight, has a part for each.",
		"2. A part's kind is the name of one workflow below, or answer.",
		"3. A part's text is the whole stretch of the message that belongs to it, copied word for word: all its words, not only its number, such as \"I had rice for breakfast\" or \"my weight is 75 kg\". Words that correct or repeat each other, such as \"two eggs, no, three\", stay one part. Never copy words from the context.",
		"4. Use answer only when a question is open and the message answers it.",
		"5. Set sure to true when each part fits one workflow, and leave alternatives empty. Most messages are sure, and a greeting or a plain question always is.",
		"6. Set sure to false only when the message can be read in two ways that go to different workflows. Then leave parts empty and give exactly two alternatives. Each has at least one part, and a short label that tells it apart from the other.",
		"The workflows:",
		...workflows.map((workflow) => `- ${workflow.kind}: ${workflow.description}`),
		"- answer: the message answers the open question.",
	];
	return lines.join("\n");
}

export const ROUTE_RULES = routeRules(WORKFLOWS);

export const ROUTE_GOAL = "Return the route: whether it is sure, its parts, or two alternatives when it is not sure.";

export const REPLY_RULES = [
	"You write one short reply to the person who logs weight, food and training, and who asks about it.",
	"Write only what the facts say, in plain words, in one to three short sentences, and address the person as you.",
	"Use only the numbers in the facts, and write no other number.",
].join(" ");

export const REPLY_GOAL = "Return the reply as the reply field of the JSON.";
