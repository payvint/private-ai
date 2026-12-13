import { afterEach, describe, expect, it } from "vitest";
import { type ReportStub, startReportStub } from "../../scripts/spike/report-stub.ts";

let stub: ReportStub | undefined;

afterEach(async () => {
	await stub?.close();
	stub = undefined;
});

describe("the report stub", () => {
	it("binds to 127.0.0.1 only", async () => {
		stub = await startReportStub(0);
		expect(stub.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
	});

	it("answers /ping with 204", async () => {
		stub = await startReportStub(0);
		expect((await fetch(`${stub.url}/ping`)).status).toBe(204);
	});

	it("answers any other GET with its text, and needs no key", async () => {
		stub = await startReportStub(0);
		const page = await fetch(`${stub.url}/`);
		expect(page.status).toBe(200);
		expect(await page.text()).toContain("report stub");
	});

	it("refuses methods other than GET", async () => {
		stub = await startReportStub(0);
		const post = await fetch(`${stub.url}/`, { method: "POST" });
		expect(post.status).toBe(405);
	});
});
