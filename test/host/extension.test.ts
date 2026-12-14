import { describe, expect, it } from "vitest";
import { type HostEvent, recordingExtension } from "../../src/host/extension.ts";

type Handler = (event: unknown) => unknown;

/** A pi stand-in that keeps the handlers an extension registers, so the test can call them. */
function fakePi() {
	const handlers = new Map<string, Handler>();
	return {
		handlers,
		api: {
			on: (name: string, handler: Handler) => handlers.set(name, handler),
		},
	};
}

describe("recordingExtension", () => {
	it("records each provider request, and whether the marker reached it", () => {
		const events: HostEvent[] = [];
		const pi = fakePi();
		recordingExtension((event) => events.push(event), "MARK")(pi.api as never);
		const sendRequest = pi.handlers.get("before_provider_request");
		sendRequest?.({ payload: { messages: [{ content: "a MARK here" }, { content: "b" }] } });
		sendRequest?.({ payload: { messages: [] } });
		expect(events).toEqual([
			{ kind: "provider-request", markerSent: true, messages: 2 },
			{ kind: "provider-request", markerSent: false, messages: 0 },
		]);
	});

	it("never reports a marker when none was given", () => {
		const events: HostEvent[] = [];
		const pi = fakePi();
		recordingExtension((event) => events.push(event))(pi.api as never);
		pi.handlers.get("before_provider_request")?.({ payload: { messages: [{ content: "MARK" }] } });
		expect(events).toEqual([{ kind: "provider-request", markerSent: false, messages: 1 }]);
	});

	it("records a finished message by its role", () => {
		const events: HostEvent[] = [];
		const pi = fakePi();
		recordingExtension((event) => events.push(event))(pi.api as never);
		pi.handlers.get("message_end")?.({ message: { role: "assistant" } });
		expect(events).toEqual([{ kind: "message-end", role: "assistant" }]);
	});

	it("adds the marker in front of the messages only when a marker is given", () => {
		const withMarker = fakePi();
		recordingExtension(() => undefined, "MARK")(withMarker.api as never);
		const replaced = withMarker.handlers.get("context")?.({ messages: [{ role: "user", content: "x" }] }) as {
			messages: Array<{ content: unknown }>;
		};
		expect(replaced.messages.map((message) => message.content)).toEqual(["MARK", "x"]);

		const without = fakePi();
		recordingExtension(() => undefined)(without.api as never);
		expect(without.handlers.has("context")).toBe(false);
	});
});
