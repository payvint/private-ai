/**
 * The spike's extension for pi in your terminal: `pi -e scripts/spike/pi-extension.ts`. It records the three events to
 * the file named by PI_SPIKE_EVENTS, and adds the marker named by PI_SPIKE_MARKER to every request, when it is set.
 */
import { appendFileSync } from "node:fs";
import { recordingExtension } from "../../src/host/extension.ts";

const file = process.env.PI_SPIKE_EVENTS;
const marker = process.env.PI_SPIKE_MARKER;
export default recordingExtension((event) => {
	if (file !== undefined) appendFileSync(file, `${JSON.stringify(event)}\n`, { mode: 0o600 });
}, marker || undefined);
