import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ReportStub, readKey, startReportStub } from "../../scripts/spike/report-stub.ts";

const KEY = randomBytes(32).toString("hex");
let base = "";
let stub: ReportStub | undefined;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "pai-ticket03-report-"));
});

afterEach(async () => {
	await stub?.close();
	stub = undefined;
	rmSync(base, { recursive: true, force: true });
});

describe("the report stub", () => {
	it("binds to 127.0.0.1 only", async () => {
		stub = await startReportStub(KEY, 0);
		expect(stub.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
	});

	it("answers /ping with 204, and refuses everything else without the key", async () => {
		stub = await startReportStub(KEY, 0);
		expect((await fetch(`${stub.url}/ping`)).status).toBe(204);
		const bare = await fetch(`${stub.url}/`);
		expect(bare.status).toBe(401);
		expect(await bare.text()).not.toContain(KEY);
	});

	it("refuses a wrong key", async () => {
		stub = await startReportStub(KEY, 0);
		const wrong = await fetch(`${stub.url}/`, { headers: { authorization: `Bearer ${"0".repeat(64)}` } });
		expect(wrong.status).toBe(401);
	});

	it("answers with the right key", async () => {
		stub = await startReportStub(KEY, 0);
		const right = await fetch(`${stub.url}/`, { headers: { authorization: `Bearer ${KEY}` } });
		expect(right.status).toBe(200);
		expect(await right.text()).toContain("report stub");
	});

	it("refuses methods other than GET", async () => {
		stub = await startReportStub(KEY, 0);
		const post = await fetch(`${stub.url}/`, { method: "POST", headers: { authorization: `Bearer ${KEY}` } });
		expect(post.status).toBe(405);
	});
});

describe("readKey", () => {
	it("reads the key from its file", () => {
		const path = join(base, "report-key");
		writeFileSync(path, `${KEY}\n`);
		expect(readKey(path)).toBe(KEY);
	});

	it("refuses a short key, so the stub never starts open", () => {
		const path = join(base, "report-key");
		writeFileSync(path, "short\n");
		expect(() => readKey(path)).toThrow();
	});
});
