import { chmodSync, closeSync, mkdirSync, openSync } from "node:fs";

/** A folder only you can read: created with mode 0700, and set to 0700 if it was there already. */
export function privateFolder(path: string): void {
	mkdirSync(path, { recursive: true, mode: 0o700 });
	chmodSync(path, 0o700);
}

/** A file only you can read: created empty with mode 0600 if it's missing, and set to 0600 either way. */
export function privateFile(path: string): void {
	closeSync(openSync(path, "a", 0o600));
	chmodSync(path, 0o600);
}
