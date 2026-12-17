/**
 * `npm run pair` (ticket 11): writes a one-time code for your Telegram chat. Send the code to your bot within the time shown.
 * The running service pairs the chat that sends it. The code is printed here only: it is never logged or written in clear.
 * The code goes into the service's database (ticket 46), which this script opens without changing its schema.
 */
import { CONFIG, paths } from "../src/config.ts";
import { errorCode } from "../src/channels/telegram/api.ts";
import { startPairing } from "../src/channels/telegram/pairing.ts";
import { openServiceDatabase } from "../src/store/database.ts";

/** Opens the service's database, or says why it can't and returns undefined. */
function open() {
	try {
		return openServiceDatabase(paths().database);
	} catch (error) {
		const code = error instanceof Error ? error.message : "store.failed";
		if (code === "store.missing") console.log("The service has no database yet. Start it first: npm run deploy, then npm run status.");
		else if (code === "store.version_mismatch") console.log("The service's database is at another version than this checkout. Deploy this checkout first: npm run deploy.");
		else throw error;
		process.exitCode = 1;
		return undefined;
	}
}

const replace = process.argv.includes("--replace");
const db = open();
if (db !== undefined) {
	try {
		const code = startPairing(db, new Date(), replace);
		console.log(`Send this code to your bot within ${CONFIG.telegram.pairingMinutes} minutes: ${code}`);
		console.log("The service must be running to see it: npm run status should show it.");
	} catch (error) {
		if (errorCode(error) !== "telegram.already_paired") throw error;
		console.log("This assistant is already paired with a chat, so no code was written.");
		console.log("To pair another chat, run: npm run pair -- --replace");
		console.log("With --replace, the chat paired now stops being heard as soon as the new code is written.");
		process.exitCode = 1;
	} finally {
		db.close();
	}
}
