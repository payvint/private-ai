import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import privateAi from "../src/extension/index.ts";

describe("the extension's entry", () => {
	it("loads without touching pi yet", () => {
		const pi = new Proxy({} as ExtensionAPI, {
			get: () => {
				throw new Error("the extension used pi");
			},
		});
		expect(() => privateAi(pi)).not.toThrow();
	});
});
