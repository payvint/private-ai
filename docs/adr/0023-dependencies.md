# ADR 23: Dependencies pinned exactly

**Status:** accepted, 2026-12-12
**From:** architecture, section 3 (Versions)

## Context

- pi and Claude Code both release often, and changes reach the process that holds your data. For example, pi 1.8.0 changed which folder `SessionManager.open` uses.
- pi-durable's storage migrations can't be undone.

## Decision

- pi, pi-durable and Claude Code's SDK are pinned to exact versions in `package.json`. The SDK also fixes the Claude Code version it bundles.
- Dependabot opens an update PR each week. CI runs on it, and you merge it after a look at the changelog.
- Dependabot groups pi-durable with pi, whose version number it shares, so they update together.
- Before an SDK update is merged, the canary check from the spike runs again on the Mac.

## Consequences

- Feature work doesn't change these versions.
- Each deploy copies the task file first, so a rollback can restore it.
