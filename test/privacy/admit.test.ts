import { describe, expect, it } from "vitest";
import { admit, type Entry, withinCap } from "../../src/privacy/admit.ts";
import { describeFailure, labelFailure } from "../../src/privacy/labels.ts";

const scale = { models: ["haiku", "sonnet", "opus"], efforts: ["low", "medium", "high"] };
const claude: Entry = { side: "claude", model: "haiku", effort: "low", cap: { model: "sonnet", effort: "medium" } };

describe("labels", () => {
	it("passes when every item is public", () => {
		expect(labelFailure([{ label: "public" }, { label: "public" }])).toBeUndefined();
	});

	it("names the first item that is not public, by position and label only", () => {
		const failure = labelFailure([{ label: "public" }, { label: "private" }, { label: "private" }]);
		expect(failure).toEqual({ index: 1, label: "private" });
		expect(describeFailure(failure ?? { index: 0, label: "" })).toBe("item 1 is labelled private, not public");
	});

	it("refuses a missing or odd label (fails closed)", () => {
		expect(labelFailure([{ label: undefined }])).toEqual({ index: 0, label: "missing" });
		expect(labelFailure([{ label: "Public" }])).toEqual({ index: 0, label: "Public" });
	});
});

describe("admit", () => {
	it("lets a Mac step read private items: the local model is on this Mac", () => {
		const verdict = admit({
			entry: { side: "mac" },
			items: [{ label: "private" }],
			asked: undefined,
			scale,
			spentThisMonth: 0,
			monthlyCapUsd: 5,
		});
		expect(verdict).toEqual({ ok: true });
	});

	it("refuses a Claude step that holds a private item, and says which", () => {
		const verdict = admit({
			entry: claude,
			items: [{ label: "public" }, { label: "private" }],
			asked: undefined,
			scale,
			spentThisMonth: 0,
			monthlyCapUsd: 5,
		});
		expect(verdict).toEqual({ ok: false, reason: "item 1 is labelled private, not public" });
	});

	it("refuses an ask above the cap and admits one within it", () => {
		const above = admit({
			entry: claude,
			items: [{ label: "public" }],
			asked: { model: "opus", effort: "low" },
			scale,
			spentThisMonth: 0,
			monthlyCapUsd: 5,
		});
		const within = admit({
			entry: claude,
			items: [{ label: "public" }],
			asked: { model: "sonnet", effort: "medium" },
			scale,
			spentThisMonth: 0,
			monthlyCapUsd: 5,
		});
		expect(above).toEqual({ ok: false, reason: "asks for a model or effort above the cap, which needs your OK" });
		expect(within).toEqual({ ok: true });
	});

	it("refuses once the monthly cap is reached", () => {
		const verdict = admit({
			entry: claude,
			items: [{ label: "public" }],
			asked: undefined,
			scale,
			spentThisMonth: 5,
			monthlyCapUsd: 5,
		});
		expect(verdict).toEqual({ ok: false, reason: "the service's monthly cap on Claude is reached" });
	});
});

describe("withinCap", () => {
	const cap = { model: "sonnet", effort: "medium" };

	it("allows a level equal to the cap, and one below it", () => {
		expect(withinCap(cap, cap, scale)).toBe(true);
		expect(withinCap({ model: "haiku", effort: "low" }, cap, scale)).toBe(true);
	});

	it("refuses a bigger model or a higher effort", () => {
		expect(withinCap({ model: "opus", effort: "medium" }, cap, scale)).toBe(false);
		expect(withinCap({ model: "sonnet", effort: "high" }, cap, scale)).toBe(false);
	});

	it("refuses a name outside the scale (fails closed)", () => {
		expect(withinCap({ model: "gpt-x", effort: "low" }, cap, scale)).toBe(false);
		expect(withinCap({ model: "haiku", effort: "turbo" }, cap, scale)).toBe(false);
		expect(withinCap({ model: "haiku", effort: "low" }, { model: "gpt-x", effort: "medium" }, scale)).toBe(false);
		expect(withinCap({ model: "haiku", effort: "low" }, { model: "sonnet", effort: "turbo" }, scale)).toBe(false);
	});
});
