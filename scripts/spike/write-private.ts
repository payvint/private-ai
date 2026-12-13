import { chmodSync, writeFileSync } from "node:fs";

/** Writes a file with mode 0600, whether or not it was there. */
export function writePrivate(path: string, text: string): void {
	writeFileSync(path, text, { mode: 0o600 });
	chmodSync(path, 0o600);
}
