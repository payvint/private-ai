import { describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { draftOf } from "../../src/intake/draft.ts";
import { scoreDrafts, weightAt } from "../../src/intake/score.ts";

/** The drafts of a message, scored with the word lists and points from config.json. */
function scored(text: string) {
	return scoreDrafts(text, draftOf(text), CONFIG.intake.words, CONFIG.intake.score);
}

/** The kilograms (or pounds, in their own unit) that are candidates in a message. */
function checked(text: string): number[] {
	return scored(text)
		.filter((draft) => draft.candidate)
		.map((draft) => draft.value);
}

/**
 * Sentences for the score. Each `own` value must be a candidate, so it is checked and never dropped. Each `drop` value must not be
 * one: those are strong evidence of someone else or of an object. Mixed cases are not listed in `drop`, because a question about
 * them is allowed. The sentences were written after the first runs of the score, so they check it; they do not prove it.
 */
const SENTENCES: Array<{ text: string; own: number[]; drop: number[] }> = [
	{ text: "75 kg is what I weigh this morning", own: [75], drop: [] },
	{ text: "I ate a bowl of porridge and a banana, then I weighed in at 74.6 kg", own: [74.6], drop: [] },
	{ text: "Had pasta with pesto for lunch, my weight after the run was 76.1 kg", own: [76.1], drop: [] },
	{ text: "Dinner was salmon and salad with a glass of wine. Weight: 73.8 kg", own: [73.8], drop: [] },
	{ text: "My dog weighs 12 kg and I weigh 77 kg", own: [77], drop: [] },
	{ text: "I had chicken and rice for lunch my weight is 74 kg", own: [74], drop: [] },
	{ text: "the bag weighs 12 kg and my weight is 77 kg", own: [77], drop: [] },
	{ text: "I lifted 100 kg on the squat rack today", own: [], drop: [100] },
	{ text: "Bench press 100 kg today", own: [], drop: [100] },
	{ text: "my wife 51 kg", own: [], drop: [51] },
	{ text: "my wife is 52 kg and my weight 71 kg", own: [71], drop: [52] },
	{ text: "pizza night, my wife is 52 kg and my weight 71 kg", own: [71], drop: [52] },
	{ text: "the tent is 2 kg and I weigh 74 kg", own: [74], drop: [2] },
	{ text: "I weighed 70 kg before the trip", own: [70], drop: [] },
	{ text: "my weight was 74 kg on Monday and 73 kg on Tuesday", own: [74, 73], drop: [] },
	{ text: "my weight is 165 lb this week", own: [165], drop: [] },
	{ text: "Good morning, my weight is 76.4 kg and I feel great", own: [76.4], drop: [] },
	{ text: "Weight this morning 75 kg, breakfast was oats", own: [75], drop: [] },
	{ text: "Ate eggs and toast, weight 75.5 kg", own: [75.5], drop: [] },
	{ text: "I had a chicken salad for lunch and my weight after the run is 72 kg", own: [72], drop: [] },
	{ text: "Can I buy 90 kg of rice?", own: [], drop: [90] },
	{ text: "I had rice, eggs and toast for breakfast my weight is 75 kg and my wife's weight is 51 kg", own: [75], drop: [] },
	{ text: "I weighed 80 kg. My son weighed 30 kg at the check up", own: [80], drop: [] },
	{ text: "I had oats and a coffee for breakfast, weighed 75 kg, and my wife 50 kg", own: [75], drop: [50] },
	{ text: "the tent weight is 2.1 kg and my weight is 74 kg", own: [74], drop: [] },
];

describe("code's score of each weight", () => {
	it("a number with a weight word and a word about you is the person's own weight, to check", () => {
		expect(scored("my weight is 73 kg")).toMatchObject([{ value: 73, candidate: true, matched: ["weight", "my"] }]);
	});

	it("a number on its own, with no words about it, is a candidate too, so a bare number is still asked about", () => {
		expect(scored("70 kg")).toMatchObject([{ score: 0, candidate: true, matched: [] }]);
	});

	it("a number next to a word about someone else is not the person's own weight", () => {
		expect(scored("my wife 51 kg")).toMatchObject([{ candidate: false }]);
	});

	it("a weight of someone else with a weight word is kept, so it is asked about rather than dropped", () => {
		expect(scored("My son weighs 30 kg")).toMatchObject([{ candidate: true }]);
	});

	it("a lift, a purchase or a price is not the person's own weight", () => {
		expect(scored("I did a bench press 90 kg today.")).toMatchObject([{ candidate: false }]);
		expect(scored("Can I buy 90 kg of rice?")).toMatchObject([{ candidate: false }]);
	});

	it("an object's weight is kept, so it is asked about rather than dropped", () => {
		expect(scored("The tent weight is 2.1 kg.")).toMatchObject([{ candidate: true }]);
	});

	it("a word in another clause does not change the score of a number", () => {
		expect(checked("my weight is 73 kg and my wife 51 kg")).toEqual([73]);
	});

	it("a weight in its own clause, after a word about someone else, is still the person's own", () => {
		expect(checked("my wife is 52 kg and weight 73 kg")).toEqual([73]);
	});

	it("two numbers with no break between them keep their own words: the wife's number is not the person's", () => {
		expect(checked("my wife 51 kg my weight 73 kg")).toEqual([73]);
	});

	it("a long sentence with food words is still scored by the words next to each number", () => {
		expect(checked("I had rice for breakfast my weight is 75 kg")).toEqual([75]);
		expect(checked("I had oats with banana for breakfast my weight is 75 kg")).toEqual([75]);
	});

	it("a wife's weight before a number that is the person's own: both are candidates, so the question asks which one", () => {
		expect(checked("my wife's weight is 51 kg and mine is 73 kg")).toEqual([51, 73]);
	});

	it("a decimal number is not split across clauses, so its clause keeps its words", () => {
		expect(scored("my wife 51.5 kg and weight 73.2 kg")).toMatchObject([
			{ value: 51.5, candidate: false },
			{ value: 73.2, candidate: true },
		]);
	});

	it("the count falls with distance: a word next to the number counts most", () => {
		expect(weightAt(0)).toBe(1);
		expect(weightAt(1)).toBeLessThan(weightAt(0));
		expect(weightAt(3)).toBeLessThan(weightAt(1));
	});

	it("a message with no weight has no scores", () => {
		expect(scoreDrafts("How is my weight trending?", [], CONFIG.intake.words, CONFIG.intake.score)).toEqual([]);
	});

	it.each(SENTENCES)("$text", ({ text, own, drop }) => {
		expect(checked(text)).toEqual(expect.arrayContaining(own));
		for (const kg of drop) expect(checked(text)).not.toContain(kg);
	});
});
