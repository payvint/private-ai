/**
 * The private-ai extension's entry, named in package.json's `pi` manifest. In pi in your terminal it loads this, and it starts
 * nothing: no queue, no runtime, no Telegram poller. Only the service loads it with its role (service.ts), so one poller runs.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function privateAi(_pi: ExtensionAPI): void {}
