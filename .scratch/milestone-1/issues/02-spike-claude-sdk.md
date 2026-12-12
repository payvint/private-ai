# Spike A: Claude Code's SDK on your plan, and what is sent

**Type:** spike
**Status:** ready-for-human
**Blocked by:** 01
**Slice:** 0 · **About:** 0.25 days · **Mac:** yes, signed in to your plan
**Docs:** architecture sections 8 (How a Claude step runs), 9 (The raw Claude request) and 20 (checks 1 and 2); research section 5 (Claude Code's SDK); ADR 2

## Why

Every Claude step rests on two facts: a query through the SDK runs on your plan with no extra usage, and the request holds only what we pass.

## What

- `scripts/spike/claude-query.ts`: one `query()` with the options of section 8: `tools: []`, `permissionMode: "dontAsk"`, `settingSources: []`, `persistSession: false`, an empty `cwd`, `maxTurns: 1`, a small `maxBudgetUsd`, our system prompt, and a prompt holding a canary value.
- `scripts/log-proxy.ts`: the local logging proxy, set through `ANTHROPIC_BASE_URL`. It writes each request and response to `.spike/` (ignored by git), and never the login header. Ticket 06 makes it the real proxy of section 9.
- You run it on the Mac, signed in with your plan. Claude Code can write and run it with you there.

## Done when

- **Check 1.** The query answers on your plan, with no extra usage in use. Record which messages and fields report the plan's state and extra usage (`rate_limit_event`, usage, `total_cost_usd`), since local mode reads them (ticket 26).
- **Check 2.** The logged request holds our system prompt and our prompt, with the canary, and no paths, machine details or settings. The log holds no login header.
  - If the proxy doesn't work with plan login, check once another way that the request holds only what we passed, such as Claude Code's debug log, and record how.
- The canary check stays as `npm run canary`, which runs again before each SDK update (section 3).
- Both results are in `docs/adr/0027-spike-results.md`, one section per check, with what was seen. Create the file if it isn't there.
