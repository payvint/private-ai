# ADR 27: Spike results (Claude Code's SDK, and what is sent)

**Status:** pending. The spike is written; its two checks have not run on the Mac yet (U).
**From:** architecture, section 20 (checks 1 and 2), sections 8 and 9; research, section 5; ADR 2

## Context

Every Claude step rests on two facts, which ticket 02 checks before any feature work:

- a query through Claude Code's SDK runs on your plan, with no extra usage;
- the request holds only what we pass.

## Results

### Check 1: the plan (U, not run yet)

Run `npm run spike` on the Mac, signed in with your plan. Then record here:

- which messages and fields report the plan's state and the extra usage (`rate_limit_event`, `usage`, `total_cost_usd`), with the values seen;
- whether `isUsingOverage`, `overageInUse` or `overageStatus` report extra usage in use, and what `rateLimitType` says.

### Check 2: what is sent (U, not run yet)

The same run records the request in `.spike/requests.jsonl` (git-ignored, mode 0600). Record here:

- whether the logged request holds our system prompt and the canary;
- whether the log holds a login header (it must not: the proxy removes them);
- whether a request holds the home folder or the machine's name (it must not).

If the proxy does not work with plan login, record here how the request was checked another way, such as Claude Code's debug log.

## Consequences

- Ticket 06 (the gateway) builds on the SDK path only after both checks pass (U).
- `npm run canary` runs the same checks again before each SDK update (architecture, section 3).
