import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { answer, serveStub } from "../../src/host/stubs.ts";

describe("answer", () => {
	it("answers the local queue's ping, and nothing else", () => {
		expect(answer("queue", "GET", "/ping")).toEqual({ status: 204, body: "" });
		expect(answer("queue", "GET", "/other")).toEqual({ status: 404, body: "" });
	});

	it("answers the report page at its root", () => {
		expect(answer("report", "GET", "/")).toEqual({ status: 200, body: "report stub\n" });
		expect(answer("report", "HEAD", "/")).toEqual({ status: 200, body: "report stub\n" });
		expect(answer("report", "GET", "/x")).toEqual({ status: 404, body: "" });
	});

	it("refuses every method that changes something", () => {
		expect(answer("queue", "POST", "/ping")).toEqual({ status: 405, body: "" });
		expect(answer("report", "DELETE", "/")).toEqual({ status: 405, body: "" });
	});
});

describe("serveStub", () => {
	let server: Server | undefined;
	afterEach(() => {
		server?.close();
		server = undefined;
	});

	it("serves on localhost, on the answers above", async () => {
		server = await serveStub("queue", 0);
		const address = server.address();
		if (typeof address !== "object" || address === null) throw new Error("no port");
		expect(address.address).toBe("127.0.0.1");
		const ok = await fetch(`http://127.0.0.1:${address.port}/ping`);
		expect(ok.status).toBe(204);
		const refused = await fetch(`http://127.0.0.1:${address.port}/ping`, { method: "POST" });
		expect(refused.status).toBe(405);
	});
});
