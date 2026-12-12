# ADR 4: One account, two folders

**Status:** accepted, 2026-12-12
**From:** architecture, section 2

## Context

- Claude Code codes on private-ai and deploys it, on the same Mac and the same macOS account that hold your data.
- Claude Code's sandbox works by denying your home folder, then allowing a folder back. An allowed-back folder beats a denied one, so a coding session can read everything inside it.
- So your data can't sit inside the folder coding uses.

## Decision

- Coding on private-ai runs in a Claude Code configuration of its own, in `~/PrivateAI/config/claude-code`, started with `pai-code`. Its sessions read and write only inside `~/AI_Work`. A hook checks every file tool call, and the sandbox covers every shell command. Your usual Claude Code settings are unchanged, except one deny rule for `~/PrivateAI` that setup offers.
- Your data sits next to it, in `~/PrivateAI`, which no coding session can read.
- The service runs a built copy from `~/AI_Work/private-ai-live`, under its own macOS sandbox. In `~/AI_Work` it writes only to the outbox.
- Claude Code deploys, rolls back and pauses the service.

## Consequences

- There are only two ways from your data to Claude: Claude steps, and the outbox. The gateway checks both (ADR 10).
- A half-finished change never reaches the service, and a rollback is one switch back to the previous copy.
- The read rules are an allow list inside your home folder, the kind of sandbox that blocked the old repo's tests. The spike runs the full check inside them before any feature work.
- A session started with plain `claude` has your usual settings. The one deny rule there covers its file tools, and its shell commands only if its sandbox is on.
