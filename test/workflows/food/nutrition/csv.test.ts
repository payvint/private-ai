import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCsv, readCsvRows } from "../../../../src/workflows/food/nutrition/csv.ts";

describe("parseCsv", () => {
	it("splits plain fields and records", () => {
		expect(parseCsv("a,b,c\n1,2,3\n")).toEqual([
			["a", "b", "c"],
			["1", "2", "3"],
		]);
	});

	it("reads quoted fields with commas, doubled quotes and newlines", () => {
		const text = 'id,name\n1,"Bread, banana, ""homestyle"""\n2,"line one\nline two"\n';
		expect(parseCsv(text)).toEqual([
			["id", "name"],
			["1", 'Bread, banana, "homestyle"'],
			["2", "line one\nline two"],
		]);
	});

	it("keeps an empty field, and a final record with no newline", () => {
		expect(parseCsv("a,,c\n1,2,")).toEqual([
			["a", "", "c"],
			["1", "2", ""],
		]);
	});

	it("treats CRLF line ends as line ends, and skips blank lines", () => {
		expect(parseCsv("a,b\r\n\r\n1,2\r\n")).toEqual([
			["a", "b"],
			["1", "2"],
		]);
	});

	it("reads a quote that starts the first field as a quoted field", () => {
		expect(parseCsv('"x,y",z\n')).toEqual([["x,y", "z"]]);
	});

	it("keeps a quote inside an unquoted field as text", () => {
		expect(parseCsv('a"b,c\n')).toEqual([['a"b', "c"]]);
	});

	it("keeps a quote after a closed field as text", () => {
		expect(parseCsv('"a"\r"b"\n')).toEqual([['a"b"']]);
	});

	it("keeps single-column rows, and rows that start with an empty field", () => {
		expect(parseCsv("a\nb\n,x\n")).toEqual([["a"], ["b"], ["", "x"]]);
	});

	it("reads an empty quoted field as an empty string", () => {
		expect(parseCsv('a,"",c\n')).toEqual([["a", "", "c"]]);
	});
});

/** The files this process has open, from the operating system's list of descriptors. */
function openFiles(): number {
	return readdirSync("/dev/fd").length;
}

describe("readCsvRows", () => {
	let folder: string;
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "private-ai-csv-"));
	});
	afterEach(() => {
		rmSync(folder, { recursive: true, force: true });
	});

	it("returns one object per record, keyed by the header, across read chunks", () => {
		const file = join(folder, "food.csv");
		writeFileSync(file, `fdc_id,description\n1,"Bananas, raw"\n2,"${"y".repeat(200_000)}"\n3,"say ""hi"""\n`);
		const rows = [...readCsvRows(file)];
		expect(rows).toHaveLength(3);
		expect(rows[0]).toEqual({ fdc_id: "1", description: "Bananas, raw" });
		expect(rows[1]?.description).toHaveLength(200_000);
		expect(rows[2]).toEqual({ fdc_id: "3", description: 'say "hi"' });
	});

	it("reads a last record that has no newline", () => {
		const file = join(folder, "end.csv");
		writeFileSync(file, "id,name\n1,x");
		expect([...readCsvRows(file)]).toEqual([{ id: "1", name: "x" }]);
	});

	it("closes its file when it is read to the end, or stopped early", () => {
		const file = join(folder, "close.csv");
		writeFileSync(file, "a\n1\n");
		const before = openFiles();
		for (let i = 0; i < 300; i += 1) {
			expect([...readCsvRows(file)]).toEqual([{ a: "1" }]);
			const reader = readCsvRows(file);
			reader.next();
			reader.return(undefined);
		}
		expect(openFiles()).toBe(before);
	});

	it("gives a short row empty values for the missing columns", () => {
		const file = join(folder, "short.csv");
		writeFileSync(file, "a,b,c\n1,2\n");
		expect([...readCsvRows(file)]).toEqual([{ a: "1", b: "2", c: "" }]);
	});
});
