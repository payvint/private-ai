# ADR 2: Claude through Claude Code, on your plan

**Status:** accepted, 2026-12-12
**From:** architecture, sections 3 (What runs on what), 8 (How a Claude step runs) and 21 (question 1); research, section 5

## Context

- The service needs Claude for public work: research, planning general requests, and designing training plans.
- pi bills Claude subscription use as extra usage, which costs money beyond your plan.
- Claude Code's SDK (`@anthropic-ai/claude-agent-sdk`) starts the copy of Claude Code it bundles, which uses your plan.

## Decision

- The service calls Claude only through Claude Code's SDK, on your plan. You decided to run Claude Code headless this way.
- Each Claude step is one `query()` with our system prompt, no settings or memory files, no transcript on disk, an empty working folder, and no tools or only web search and fetch.
- A monthly cap and a check on your plan's usage keep room for your own coding.

## Consequences

- The service and your coding share one plan. The cap, the weekly share and local mode (ADR 3) protect your coding.
- Claude Code may add context we don't control. The spike checks what is sent, with a canary value, and that check runs again before each SDK update.
- Anthropic's terms are worth a read before the repo goes public, since others will run it on their plans too.
