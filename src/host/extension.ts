/**
 * The spike's test extension (architecture, section 3): it loads in pi's SDK and in pi in your terminal, and records
 * the three events the spike checks. With a marker, it also adds a message to every request, to show that the
 * `context` event can change what a request sends.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export type HostEvent =
	| { kind: "provider-request"; markerSent: boolean; messages: number }
	| { kind: "message-end"; role: string };

export function recordingExtension(record: (event: HostEvent) => void, marker?: string) {
	return (pi: ExtensionAPI): void => {
		pi.on("before_provider_request", (event) => {
			const markerSent = marker !== undefined && JSON.stringify(event.payload).includes(marker);
			const messages = (event.payload as { messages?: unknown[] }).messages?.length ?? 0;
			record({ kind: "provider-request", markerSent, messages });
		});
		pi.on("message_end", (event) => record({ kind: "message-end", role: event.message.role }));
		if (marker !== undefined) {
			pi.on("context", (event) => ({
				messages: [{ role: "user", content: marker, timestamp: Date.now() }, ...event.messages],
			}));
		}
	};
}
