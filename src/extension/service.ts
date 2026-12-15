/**
 * The service's role for the private-ai extension (architecture, section 3). The host loads the extension with this role,
 * and the terminal's pi loads the default entry (index.ts), which starts nothing. Ticket 11 adds the Telegram intake here:
 * only the service may poll Telegram, so one poller runs.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export function serviceRole(): (pi: ExtensionAPI) => void {
	return (_pi: ExtensionAPI): void => {};
}
