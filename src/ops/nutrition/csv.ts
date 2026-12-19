import { closeSync, openSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

/** How many bytes one read takes, so a large file is never held whole. */
const CHUNK_BYTES = 1 << 16;

/**
 * A CSV parser (RFC 4180): quoted fields, doubled quotes, commas and newlines inside quotes, and CRLF or LF line ends.
 * A blank line is skipped. Text can arrive in pieces, so the state carries across `feed` calls.
 */
class CsvParser {
	private record: string[] = [];
	private field = "";
	/** No character of the current field has been read yet, so a quote here opens a quoted field. */
	private atStart = true;
	private inQuotes = false;
	/** Inside quotes, a quote was read: the next character says whether it was doubled or closed the field. */
	private quotePending = false;
	private rows: string[][] = [];

	feed(text: string): string[][] {
		for (const char of text) this.step(char);
		return this.take();
	}

	/** The text has ended: the last record is closed, even without a newline. A blank end adds nothing. */
	end(): string[][] {
		this.endRecord();
		return this.take();
	}

	private step(char: string): void {
		if (this.inQuotes) {
			this.stepQuoted(char);
			return;
		}
		if (char === '"' && this.atStart) {
			this.inQuotes = true;
			this.atStart = false;
		} else if (char === ",") {
			this.endField();
		} else if (char === "\n") {
			this.endRecord();
		} else if (char !== "\r") {
			this.field += char;
			this.atStart = false;
		}
	}

	private stepQuoted(char: string): void {
		if (this.quotePending) {
			this.quotePending = false;
			if (char === '"') {
				this.field += '"';
				return;
			}
			this.inQuotes = false;
			this.step(char);
			return;
		}
		if (char === '"') this.quotePending = true;
		else this.field += char;
	}

	private endField(): void {
		this.record.push(this.field);
		this.field = "";
		this.atStart = true;
	}

	private endRecord(): void {
		this.endField();
		const blank = this.record.length === 1 && this.record[0] === "";
		if (!blank) this.rows.push(this.record);
		this.record = [];
	}

	private take(): string[][] {
		const rows = this.rows;
		this.rows = [];
		return rows;
	}
}

/** Parses a whole CSV text. Files are read with readCsvRows, which keeps only one chunk in memory at a time. */
export function parseCsv(text: string): string[][] {
	const parser = new CsvParser();
	return [...parser.feed(text), ...parser.end()];
}

/**
 * Reads a CSV file record by record. The first record is the header; each later record becomes an object keyed by the
 * header. A short record gets empty strings for its missing columns.
 */
export function* readCsvRows(path: string): Generator<Record<string, string>> {
	const fd = openSync(path, "r");
	const decoder = new StringDecoder("utf8");
	const buffer = Buffer.alloc(CHUNK_BYTES);
	const parser = new CsvParser();
	let header: string[] | undefined;
	try {
		for (;;) {
			const bytes = readSync(fd, buffer, 0, buffer.length, null);
			const last = bytes === 0;
			const text = last ? decoder.end() : decoder.write(buffer.subarray(0, bytes));
			const rows = last ? [...parser.feed(text), ...parser.end()] : parser.feed(text);
			for (const row of rows) {
				if (header === undefined) header = row;
				else yield toObject(header, row);
			}
			if (last) return;
		}
	} finally {
		closeSync(fd);
	}
}

function toObject(header: readonly string[], row: readonly string[]): Record<string, string> {
	const out: Record<string, string> = {};
	header.forEach((name, i) => {
		out[name] = row[i] ?? "";
	});
	return out;
}
