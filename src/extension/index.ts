/**
 * The private-ai extension's entry, named in package.json's `pi` manifest (ADR 1). It loads in the service host and in
 * pi in your terminal. Its commands and intake arrive with later tickets.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function privateAi(_pi: ExtensionAPI): void {}
