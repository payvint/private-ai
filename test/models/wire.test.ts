import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../../src/config.ts";
import { productionGateway } from "../../src/models/wire.ts";

const log = { write: () => undefined };
const db = {} as unknown as DatabaseSync;

describe("the production wiring of the gateway", () => {
	let saved: string | undefined;
	beforeEach(() => {
		saved = process.env.USER;
	});
	afterEach(() => {
		if (saved === undefined) delete process.env.USER;
		else process.env.USER = saved;
	});

	it("builds the gateway from config.json", () => {
		process.env.USER = "tester";
		const options = productionGateway(db, log);
		expect(options.localModel).toBe(CONFIG.models.local.text);
		expect(options.monthlyCapUsd).toBe(CONFIG.models.claude.monthlyCapUsd);
		expect(options.table.kinds()).toEqual(Object.keys(CONFIG.models.table));
	});

	it("refuses to build the Claude side without the login user", () => {
		delete process.env.USER;
		expect(() => productionGateway(db, log)).toThrow("USER is not set");
	});

	it("makes and releases a working folder, and starts and stops a proxy on this Mac, with no request", async () => {
		process.env.USER = "tester";
		const options = productionGateway(db, log);
		const folder = options.claude.newFolder();
		options.claude.releaseFolder(folder);
		const proxy = await options.claude.startProxy(() => undefined);
		expect(proxy.url.startsWith("http://127.0.0.1:")).toBe(true);
		await proxy.close();
	});
});
