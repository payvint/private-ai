# Spike A: Claude Code's SDK on your plan, and what is sent

**Type:** spike
**Status:** in progress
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

## Comments

- 2026-12-12: Built the scripts and their pure checks, not the Mac run. `npm run spike` (`scripts/spike/claude-query.ts`) starts the proxy in the same process, so it needs no second terminal. `npm run canary` (`scripts/spike/canary.ts`) runs the same checks and exits non-zero on a failure. The checks on the log are in `scripts/spike/redact.ts`, with unit tests in `test/spike/redact.test.ts`; they run on made-up records, not on a real request.
- 2026-12-12: The spike removes `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` from the environment of its run. With either set, Claude Code would bill the API instead of your plan, and check 1 would not test the plan.
- 2026-12-12: Not run, so checks 1 and 2 are not measured (U). The proxy's forwarding and its redaction of the login headers are untested against the real API until the Mac run. Run `npm run spike` on the Mac, signed in with your plan, then fill in ADR 27. The ticket stays `in progress` until then.
- 2026-12-12: The scripts run on Node 26 here. Node 22 is the target: CI runs 22, and `package.json` requires `>=22.19.0 <23`.
- 2026-12-12: Run on the Mac (`npm run spike`, from the main checkout). Check 1 passes: the query succeeded, and no rate-limit message reports extra usage. Check 2 fails on one item: the second request carries Claude Code's environment block (working directory, git status, platform, OS version). The working directory sits under the home folder. Details and the two options are in ADR 27. The ticket stays `in progress` until check 2 passes or the design changes (U).
- 2026-12-12: The run printed field names, not values, so `apiKeySource` is not yet recorded as a plan login. The next run should print its value too.
- 2026-12-12: Node: the target is now Node 26, not 22. `package.json` requires `>=26` and CI runs 26 (ADR 28), so the Node 22 note above no longer holds. The spike changed after the Mac run: it sends only `USER` and the proxy address, it reads the model from `scripts/spike/config.json` (Haiku only), it adds an `only-haiku` check, and it deletes its temporary folder. The next Mac run must follow those changes (U).
