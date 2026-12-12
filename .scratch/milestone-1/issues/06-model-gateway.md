# The model gateway: clients, labels, caps and the public writer

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 02, 05
**Slice:** 0 · **About:** 0.5 days · **Mac:** at the end
**Docs:** architecture sections 3 (Components), 7 (The gateway), 8 (Starting model table, How a Claude step runs) and 9; ADRs 8, 10 and 11

## Why

The gateway is the only path to any model. It checks the labels of everything bound for Claude or the outbox, keeps the caps, and logs every call.

## What

- `src/models/`: one interface for a model step, with these clients:
  - ollama, called directly, with its JSON schema mode for structured output;
  - Claude Code's SDK: one `query()` per step, with the options of section 8, through the logging proxy from ticket 02;
  - Laya, over its own small local server, optional.

  The pi session client, for local sessions with several turns or tools, comes with ticket 25.
- **Labels, failing closed.** A Claude request may hold only items labelled public. Anything else is refused, and the refusal is logged.
- **The public writer** (`src/privacy/public-writer.ts`): writes `status.json` and coding tasks to the outbox, through the same check.
- **Caps.** The model table and its caps live in config (section 8). A step that asks for more than its cap is refused; asking you for approval comes with plans (ticket 24). Each Claude step gets its `maxTurns` and `maxBudgetUsd`. The service's Claude use is counted against its monthly cap; the switch to local mode comes in ticket 26.
- **The call log.** Every call writes a record (ticket 05), and a Claude step also gets its raw request from the proxy.
- **The fake model kit:** a fake for each client that returns scripted responses and records each request. Every later test uses it.

## Done when

- Tests with the fake models: a private item never reaches the Claude client or the outbox; every call writes a full record; a step over its cap is refused; structured output parses, or the step fails.
- On the Mac: one real ollama call and one real Claude call each write a full record.
