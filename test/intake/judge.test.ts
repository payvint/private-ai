import { describe, expect, it } from "vitest";
import type { DraftWeight } from "../../src/intake/draft.ts";
import { judge } from "../../src/intake/judge.ts";
import type { ModelPart, ModelReading } from "../../src/intake/reading-schema.ts";

const draft = (value: number, unit: "kg" | "lb" = "kg", text = `${value} ${unit}`): DraftWeight => ({ kind: "weight", value, unit, text });
const part = (overrides: Partial<ModelPart> & Pick<ModelPart, "kind" | "text">): ModelPart => ({ fromDraft: false, ...overrides });
const sure = (parts: ModelPart[]): ModelReading => ({ sure: true, parts, alternatives: [] });

describe("judging the model's reading against code's draft", () => {
	it("returns the model's values where the model agrees with the draft", () => {
		const verdict = judge([draft(70.2, "kg", "70.2 kg")], sure([part({ kind: "weight", text: "70.2 kg", value: 70.2, unit: "kg", fromDraft: true })]), 2);
		expect(verdict).toEqual({
			status: "split",
			parts: [{ kind: "weight", text: "70.2 kg", value: 70.2, unit: "kg" }],
			overrules: [],
		});
	});

	it("logs an overrule when the model reads a question where code read a weight (the tuna case)", () => {
		const verdict = judge(
			[draft(90, "kg", "90 kg")],
			sure([part({ kind: "question or request", text: "is it possible to buy tuna with 90 kg of weight for my birthday" })]),
			2,
		);
		expect(verdict).toEqual({
			status: "split",
			parts: [
				{ kind: "question or request", text: "is it possible to buy tuna with 90 kg of weight for my birthday" },
				{ kind: "weight", text: "90 kg", value: 90, unit: "kg" },
			],
			overrules: [{ code: "weight 90 kg", model: "question or request", text: "90 kg" }],
		});
	});

	it("keeps code's weight as a weight part when the model keeps no weight, so it is asked about rather than dropped", () => {
		const verdict = judge(
			[draft(70, "kg", "70 kg")],
			sure([part({ kind: "food", text: "tuna and rice" }), part({ kind: "food", text: "rice" })]),
			2,
		);
		expect(verdict).toMatchObject({
			status: "split",
			parts: [{ kind: "food" }, { kind: "food" }, { kind: "weight", text: "70 kg", value: 70, unit: "kg" }],
			overrules: [{ code: "weight 70 kg", model: "food" }],
		});
	});

	it("asks which of two weights is the body weight when code read two and the model keeps none, keeping the other parts", () => {
		expect(judge([draft(70), draft(72)], sure([part({ kind: "food", text: "tuna" })]), 2)).toMatchObject({
			status: "two weights",
			weights: [
				{ kind: "weight", value: 70, unit: "kg" },
				{ kind: "weight", value: 72, unit: "kg" },
			],
			rest: [{ kind: "food", text: "tuna" }],
		});
	});

	it("asks which of two weights when the model reads both, and fails when it reads three", () => {
		const weight = (value: number) => part({ kind: "weight", text: `${value} kg`, value, unit: "kg" });
		expect(judge([], sure([weight(77), weight(48)]), 2)).toMatchObject({ status: "two weights", weights: [{ value: 77 }, { value: 48 }], rest: [] });
		expect(judge([], sure([weight(77), weight(48), weight(50)]), 2)).toEqual({ status: "failed", reason: "more than two weights" });
	});

	it("fails a question whose reading holds two weights, since its button would store both", () => {
		const weight = (value: number) => part({ kind: "weight", text: `${value} kg`, value, unit: "kg" });
		const alternatives = [
			{ label: "a", parts: [weight(77), weight(48)] },
			{ label: "b", parts: [part({ kind: "food", text: "2 eggs" })] },
		];
		expect(judge([], { sure: false, parts: [], alternatives }, 2)).toEqual({ status: "failed", reason: "more than one weight" });
	});

	it("logs a weight the model reads that code did not", () => {
		const verdict = judge([], sure([part({ kind: "weight", text: "seventy kilos", value: 70, unit: "kg" })]), 2);
		expect(verdict).toMatchObject({ status: "split", overrules: [{ code: "no weight", model: "weight" }] });
	});

	it("asks with the two readings when the model is not sure", () => {
		const first = [part({ kind: "food", text: "2 eggs and toast" }), part({ kind: "question or request", text: "is that enough protein?" })];
		const second = [part({ kind: "question or request", text: "is that enough protein?" })];
		const verdict = judge([], { sure: false, parts: [], alternatives: [{ label: "log the meal and answer the question", parts: first }, { label: "only answer the question", parts: second }] }, 2);
		expect(verdict).toEqual({
			status: "ask",
			labels: ["log the meal and answer the question", "only answer the question"],
			readings: [
				[
					{ kind: "food", text: "2 eggs and toast" },
					{ kind: "question or request", text: "is that enough protein?" },
				],
				[{ kind: "question or request", text: "is that enough protein?" }],
			],
		});
	});

	it("fails when the model gives other than the number of readings a question offers", () => {
		const verdict = judge([], { sure: false, parts: [], alternatives: [{ label: "only one", parts: [part({ kind: "food", text: "x" })] }] }, 2);
		expect(verdict).toEqual({ status: "failed", reason: "the model did not give two readings" });
	});

	it("a reading with no parts and no weight in code's draft is a request code cannot answer, so it is said so and nothing is logged", () => {
		expect(judge([], sure([]), 2)).toEqual({ status: "split", parts: [{ kind: "question or request", text: "" }], overrules: [] });
	});

	it("a reading with no parts keeps code's weight, so the weight is asked about rather than dropped", () => {
		expect(judge([draft(45, "kg", "45 kg")], sure([]), 2)).toMatchObject({
			status: "split",
			parts: [{ kind: "weight", text: "45 kg", value: 45, unit: "kg" }],
		});
	});

	it("fails a weight with no value or unit, rather than storing a guess", () => {
		expect(judge([], sure([part({ kind: "weight", text: "heavy" })]), 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
	});

	it("matches a weight to the draft by value, whatever words the model used", () => {
		const verdict = judge([draft(70, "kg", "70 kg")], sure([part({ kind: "weight", text: "seventy kilos", value: 70, unit: "kg" })]), 2);
		expect(verdict).toMatchObject({ status: "split", overrules: [] });
	});

	it("does not match a part of another kind to the draft, even with the same value", () => {
		const verdict = judge([draft(70, "kg", "70 kg")], sure([part({ kind: "food", text: "70 kg of rice", value: 70, unit: "kg" })]), 2);
		expect(verdict).toMatchObject({ overrules: [{ code: "weight 70 kg", model: "food", text: "70 kg" }] });
	});

	it("logs a missed and an added weight when the model reads a different value", () => {
		const verdict = judge([draft(70, "kg", "70 kg")], sure([part({ kind: "weight", text: "72 kg", value: 72, unit: "kg" })]), 2);
		expect(verdict).toMatchObject({
			overrules: [
				{ code: "weight 70 kg", model: "weight", text: "70 kg" },
				{ code: "no weight", model: "weight", text: "72 kg" },
			],
		});
	});

	it("keeps the draft when the model reads its weight beside another part", () => {
		const verdict = judge(
			[draft(70, "kg", "70 kg")],
			sure([part({ kind: "weight", text: "70 kg", value: 70, unit: "kg" }), part({ kind: "food", text: "2 eggs" })]),
			2,
		);
		expect(verdict).toMatchObject({ status: "split", overrules: [] });
	});

	it("names every kind the model read when it overrules code", () => {
		const verdict = judge(
			[draft(70, "kg", "70 kg")],
			sure([part({ kind: "food", text: "2 eggs" }), part({ kind: "question or request", text: "is 70 kg a lot?" })]),
			2,
		);
		expect(verdict).toMatchObject({ overrules: [{ code: "weight 70 kg", model: "food, question or request", text: "70 kg" }] });
	});

	it("fails a weight with a value but no unit, and one with a unit but no value", () => {
		expect(judge([], sure([part({ kind: "weight", text: "70", value: 70 })]), 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
		expect(judge([], sure([part({ kind: "weight", text: "kg", unit: "kg" })]), 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
	});

	it("fails a question when the second reading has the bad weight, not only the first", () => {
		const alternatives = [
			{ label: "a", parts: [part({ kind: "food", text: "2 eggs" })] },
			{ label: "b", parts: [part({ kind: "weight", text: "x" })] },
		];
		expect(judge([], { sure: false, parts: [], alternatives }, 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
	});

	it("takes the one weight code read as the value of a weight the model left without one", () => {
		const verdict = judge([draft(70.2, "kg", "70.2 kg")], sure([part({ kind: "weight", text: "a weight", unit: "kg" })]), 2);
		expect(verdict).toMatchObject({ status: "split", parts: [{ kind: "weight", value: 70.2, unit: "kg" }], overrules: [] });
	});

	it("keeps one weight the model read twice, once from the draft and once from its own words, with the same value and unit", () => {
		const verdict = judge(
			[draft(45, "kg", "45 kg")],
			sure([
				part({ kind: "weight", text: "45 kg", value: 45, unit: "kg", fromDraft: true }),
				part({ kind: "weight", text: "my wife weight is 45 kg", value: 45, unit: "kg" }),
			]),
			2,
		);
		expect(verdict).toMatchObject({ status: "split", parts: [{ kind: "weight", value: 45, unit: "kg" }], overrules: [] });
		if (verdict.status === "split") expect(verdict.parts).toHaveLength(1);
	});

	it("fails a weight without a value when code read more than one weight, rather than guessing which", () => {
		const drafts = [draft(70.2, "kg", "70.2 kg"), draft(72, "kg", "72 kg")];
		expect(judge(drafts, sure([part({ kind: "weight", text: "a weight" })]), 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
	});

	it("fails a question when a reading has no parts, since a button for it would do nothing", () => {
		const alternatives = [{ label: "a", parts: [part({ kind: "food", text: "2 eggs" })] }, { label: "b", parts: [] }];
		expect(judge([], { sure: false, parts: [], alternatives }, 2)).toEqual({ status: "failed", reason: "a reading has no parts" });
	});

	it("fails a question whose alternative is a weight without a value", () => {
		const alternatives = [{ label: "a", parts: [part({ kind: "weight", text: "x" })] }, { label: "b", parts: [part({ kind: "food", text: "2 eggs" })] }];
		expect(judge([], { sure: false, parts: [], alternatives }, 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
	});

	it("takes code's value for a weight the model left without one, and keeps the model's unit", () => {
		const verdict = judge([draft(70)], sure([part({ kind: "weight", text: "154 lb", unit: "lb" })]), 2);
		expect(verdict).toMatchObject({ status: "split", parts: [{ value: 70, unit: "lb" }] });
	});

	it("takes code's unit for a weight with code's value and no unit", () => {
		const verdict = judge([draft(70.2, "lb", "70.2 lb")], sure([part({ kind: "weight", text: "70.2", value: 70.2 })]), 2);
		expect(verdict).toMatchObject({ status: "split", parts: [{ value: 70.2, unit: "lb" }] });
	});

	it("keeps the model's own unit on a weight whose value is code's, even when code's unit differs", () => {
		const verdict = judge([draft(70)], sure([part({ kind: "weight", text: "70 lb", value: 70, unit: "lb" })]), 2);
		expect(verdict).toMatchObject({ status: "split", parts: [{ value: 70, unit: "lb" }] });
	});

	it("fails a weight with no unit when its value is not code's, rather than guessing the unit", () => {
		const verdict = judge([draft(70)], sure([part({ kind: "weight", text: "80", value: 80 })]), 2);
		expect(verdict).toEqual({ status: "failed", reason: "a weight without a value or unit" });
	});

	it("asks a question whose readings each hold one weight", () => {
		const reading = {
			sure: false,
			parts: [],
			alternatives: [
				{ label: "weight", parts: [part({ kind: "weight", text: "70 kg", value: 70, unit: "kg" })] },
				{ label: "other", parts: [part({ kind: "question or request", text: "a question" })] },
			],
		} as unknown as ModelReading;
		expect(judge([draft(70)], reading, 2)).toMatchObject({ status: "ask", labels: ["weight", "other"] });
	});

	it("a weight the model gave as zero takes code's value, as one with no value does", () => {
		const verdict = judge([draft(70)], sure([part({ kind: "weight", text: "70 kg", value: 0, unit: "kg" })]), 2);
		expect(verdict).toMatchObject({ status: "split", parts: [{ value: 70, unit: "kg" }] });
	});

	it("a weight of zero or below with no draft to take a value from fails, rather than asking to store it", () => {
		for (const value of [0, -1]) {
			const verdict = judge([], sure([part({ kind: "weight", text: "a weight", value, unit: "kg" })]), 2);
			expect(verdict).toEqual({ status: "failed", reason: "a weight without a value or unit" });
		}
	});

	it("only a weight loses a value of zero: another part keeps its own", () => {
		const verdict = judge([], sure([part({ kind: "question or request", text: "zero sugar?", value: 0 })]), 2);
		expect(verdict).toMatchObject({ status: "split", parts: [{ kind: "question or request", value: 0 }] });
	});
});

describe("code's reading of the weights, when code is sure which one is yours", () => {
	const weight = (value: number) => part({ kind: "weight", text: `${value} kg`, value, unit: "kg" });

	it("with one candidate and another weight, an unsure model gives a split with only the candidate's weight, and records the overrule", () => {
		const model: ModelReading = {
			sure: false,
			parts: [weight(120)],
			alternatives: [
				{ label: "the bench press is 120 kg", parts: [weight(120)] },
				{ label: "my body weight is 120 kg", parts: [weight(120)] },
			],
		};
		expect(judge([draft(80, "kg", "80 kg")], model, 2, [draft(120, "kg", "120 kg")])).toEqual({
			status: "split",
			parts: [{ kind: "weight", text: "80 kg", value: 80, unit: "kg" }],
			overrules: [
				{ code: "weight 80 kg", model: "weight", text: "80 kg" },
				{ code: "no weight", model: "weight", text: "120 kg" },
			],
		});
	});

	it("with one candidate and another weight, a sure model keeps its non-weight parts and drops its weights", () => {
		const verdict = judge([draft(80, "kg", "80 kg")], sure([weight(120), weight(80)]), 2, [draft(120, "kg", "120 kg")]);
		expect(verdict).toMatchObject({ status: "split", parts: [{ kind: "weight", value: 80, unit: "kg", text: "80 kg" }] });
		if (verdict.status === "split") expect(verdict.parts).toHaveLength(1);
	});

	it("with one candidate and another weight, a sure model keeps its training part and the candidate's weight", () => {
		const verdict = judge(
			[draft(80, "kg", "80 kg")],
			sure([part({ kind: "training", text: "bench press" }), weight(120)]),
			2,
			[draft(120, "kg", "120 kg")],
		);
		expect(verdict).toMatchObject({
			status: "split",
			parts: [
				{ kind: "training", text: "bench press" },
				{ kind: "weight", text: "80 kg", value: 80, unit: "kg" },
			],
		});
	});

	it("with two candidates and another weight, the judge works as before: two weights to choose from", () => {
		const drafts = [draft(80, "kg", "80 kg"), draft(70, "kg", "70 kg")];
		const others = [draft(120, "kg", "120 kg")];
		const model = sure([part({ kind: "food", text: "tuna" })]);
		expect(judge(drafts, model, 2, others)).toEqual(judge(drafts, model, 2));
		expect(judge(drafts, model, 2, others)).toMatchObject({ status: "two weights" });
	});

	it("with one candidate and no other weight, the judge works as before", () => {
		const drafts = [draft(80, "kg", "80 kg")];
		const model = sure([part({ kind: "food", text: "tuna" })]);
		expect(judge(drafts, model, 2, [])).toEqual(judge(drafts, model, 2));
		expect(judge(drafts, model, 2, [])).toMatchObject({ status: "split", parts: [{ kind: "food" }, { kind: "weight", value: 80 }] });
	});
});
