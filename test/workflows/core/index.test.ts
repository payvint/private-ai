import { afterEach, describe, expect, it } from "vitest";
import type { LiveTask } from "../../../src/core/runtime/types.ts";
import { noWorkflows } from "../../../src/workflows/core/index.ts";
import { harness, type Harness } from "../harness.ts";

describe("the workflows: the step of a live task that belongs to a fixed plan", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("a step of the weight reader's plan is found; a task of a kind with no fixed plan is not", async () => {
		h = await harness([]);
		expect(h.workflows.stepOf?.({ kind: "weight@2", step: "read" } as unknown as LiveTask)).toBeDefined();
		expect(h.workflows.stepOf?.({ kind: "reading@1", step: "read" } as unknown as LiveTask)).toBeUndefined();
	});

});

describe("no workflows", () => {
	it("with no workflows, the host has no task kinds, takes no message, and finds no step", async () => {
		const none = noWorkflows();
		expect(none.kinds).toEqual([]);
		await expect(none.take({ chatId: 1, messageId: 1, text: "hi", command: undefined, replyTo: undefined, sentAt: "2026-12-15T08:00:00.000Z" })).resolves.toBeUndefined();
		expect(none.stepOf?.({ kind: "weight@2", step: "read" } as unknown as LiveTask)).toBeUndefined();
	});
});
