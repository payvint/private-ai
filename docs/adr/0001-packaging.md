# ADR 1: One pi package, with one extension

**Status:** accepted, 2026-12-12
**From:** architecture, section 3 (Packaging); research, section 5

## Context

- private-ai has to run around the clock: Telegram intake, the tasks and the scheduled jobs.
- pi has no background mode. The pi you open in a terminal stops when you close it.
- Several pi packages keep sessions running in the background, such as pi-roost, pi-session-manager and pi-better-server. The one that survives a reboot on macOS, pi-extension-cron, does it with a launchd entry too.
- Any of them would add third-party code to the process that holds your data.

## Decision

- private-ai is one pi package. Everything the agent does lives in its one extension. Nothing in pi is forked or changed.
- The package also has a small host, about 30 lines, that loads the extension through pi's SDK (`extensionFactories`).
- launchd starts the host when you log in and restarts it if it crashes. No other extension is needed for that.
- The same extension loads in pi in your terminal, where it adds `/stats`. There it reads the database and the task file without writing to them, and it doesn't poll Telegram.

## Consequences

- One codebase serves the service and your terminal.
- After a reboot the service starts again only once you log in, since launchd runs a user's agents in their login session. Messages wait in Telegram until then.
- pi updates reach us only through the pinned version (ADR 23).
- `package.json` names the extension's entry in its `pi` manifest. pi supplies its own packages to extensions, so they are peer dependencies too, as pi's packages doc asks.
