import { describe, expect, it } from "vitest";
import type { DraftWeight } from "../../src/intake/draft.ts";
import { judge } from "../../src/intake/judge.ts";
import type { ModelPart, ModelReading } from "../../src/intake/reading-schema.ts";

const draft = (value: number, unit: "kg" | "lb" = "kg", text = `${value} ${unit}`): DraftWeight => ({ kind: "weight", value, unit, text });
const part = (overrides: Partial<ModelPart> & Pick<ModelPart, "kind" | "text">): ModelPart => ({ fromDraft: false, ...overrides });
const sure = (parts: ModelPart[]): ModelReading => ({ sure: true, parts, alternatives: [] });

describe("judging the model's reading against code's draft", () => {
	it("keeps code's exact values where the model agrees", () => {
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
			parts: [{ kind: "question or request", text: "is it possible to buy tuna with 90 kg of weight for my birthday" }],
			overrules: [{ code: "weight 90 kg", model: "question or request", text: "90 kg" }],
		});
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

	it("fails a reading with no parts, rather than logging nothing as if it were a reading", () => {
		expect(judge([], sure([]), 2)).toEqual({ status: "failed", reason: "no parts" });
	});

	it("fails a weight with no value or unit, rather than storing a guess", () => {
		expect(judge([], sure([part({ kind: "weight", text: "heavy" })]), 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
	});

	it("fails a question whose alternative is a weight without a value", () => {
		const alternatives = [{ label: "a", parts: [part({ kind: "weight", text: "x" })] }, { label: "b", parts: [] }];
		expect(judge([], { sure: false, parts: [], alternatives }, 2)).toEqual({
			status: "failed",
			reason: "a weight without a value or unit",
		});
	});
});
