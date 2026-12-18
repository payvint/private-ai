import { describe, expect, it } from "vitest";
import { buildContext, type BuildInput } from "../../src/context/builder.ts";

const base: BuildInput = {
	moment: "start",
	rules: "You read one message.",
	tools: "No tools.",
	needs: "",
	lessons: [{ id: "lesson-1", version: 2, label: "public", body: "Ask once when unsure." }],
	message: "70.2 kg today",
	goal: "Return the parts of the message.",
};

describe("the context builder", () => {
	it("puts the parts in order, with the goal last, and leaves out an empty part", () => {
		const built = buildContext(base);
		expect(built.items.map((item) => item.text)).toEqual([
			"You read one message.",
			"No tools.",
			"Ask once when unsure.",
			"Input:\n70.2 kg today",
			"Return the parts of the message.",
		]);
		expect(built.items.at(-1)?.text).toBe(base.goal);
	});

	it("gives each part its label and puts the rules in the rules part", () => {
		const built = buildContext(base);
		expect(built.items.map((item) => [item.part, item.label])).toEqual([
			["rules", "public"],
			["rules", "public"],
			["content", "public"],
			["content", "private"],
			["content", "public"],
		]);
	});

	it("records a manifest of every part, with its label, its size and the lesson's ID", () => {
		const { manifest } = buildContext(base);
		expect(manifest.version).toBe(1);
		expect(manifest.moment).toBe("start");
		expect(manifest.parts.map((part) => part.name)).toEqual(["rules", "tools", "lesson", "brief", "goal"]);
		expect(manifest.parts[2]).toMatchObject({ id: "lesson-1", label: "public" });
		expect(manifest.parts[0]?.chars).toBe("You read one message.".length);
		expect(manifest.tokens).toBe(manifest.parts.reduce((sum, part) => sum + part.tokens, 0));
	});

	it("gives each part a 12-hex version of its text, and a lesson its memory item's version", () => {
		const { manifest, texts } = buildContext(base);
		for (const part of manifest.parts) expect(part.version).toMatch(/^[0-9a-f]{12}$/);
		expect(manifest.parts[2]).toMatchObject({ itemVersion: 2 });
		expect(texts.map((text) => text.text)).toEqual(partTexts(base));
	});

	it("rebuilds a resume from the record: the question and the answer are in the brief", () => {
		const built = buildContext({ ...base, moment: "resume", question: { text: "Which?", answer: "only answer the question" } });
		const brief = built.items.find((item) => item.text.startsWith("Input:"));
		expect(brief?.text).toBe("Input:\n70.2 kg today\n\nQuestion asked: Which?\nYour answer: only answer the question");
		expect(built.manifest.moment).toBe("resume");
	});

	it("says when no answer came in time, on resume", () => {
		const built = buildContext({ ...base, moment: "resume", question: { text: "Which?" } });
		expect(built.items.at(-2)?.text).toContain("No answer came in time.");
	});

	it("leaves the brief as the message alone at the start, even when a question is given", () => {
		const built = buildContext({ ...base, question: { text: "Which?" } });
		expect(built.items.at(-2)?.text).toBe("Input:\n70.2 kg today");
	});
});

/** The texts the parts of a build are made of, in order. */
function partTexts(input: BuildInput): string[] {
	return buildContext(input).items.map((item) => item.text);
}
