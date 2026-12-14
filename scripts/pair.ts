/**
 * `npm run pair` (ticket 11): writes a one-time code for your Telegram chat. Send the code to your bot within the time shown.
 * The running service pairs the chat that sends it. The code is printed here only: it is never logged or written in clear.
 */
import { CONFIG, paths } from "../src/config.ts";
import { errorCode } from "../src/channels/telegram/api.ts";
import { startPairing } from "../src/channels/telegram/pairing.ts";

const replace = process.argv.includes("--replace");
try {
	const code = startPairing(paths().settings, new Date(), replace);
	console.log(`Send this code to your bot within ${CONFIG.telegram.pairingMinutes} minutes: ${code}`);
	console.log("The service must be running to see it: npm run status should show it.");
} catch (error) {
	if (errorCode(error) !== "telegram.already_paired") throw error;
	console.log("This assistant is already paired with a chat, so no code was written.");
	console.log("To pair another chat, run: npm run pair -- --replace");
	console.log("With --replace, the chat paired now stops being heard as soon as the new code is written.");
	process.exitCode = 1;
}
