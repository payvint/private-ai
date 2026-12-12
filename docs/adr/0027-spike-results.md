# ADR 27: Spike results (Claude Code's SDK, and what is sent)

**Status:** check 1 passes; check 2 fails on one item, and the fix is open (see Consequences).
**From:** architecture, section 20 (checks 1 and 2), sections 8 and 9; research, section 5; ADR 2

## Context

Every Claude step rests on two facts, which ticket 02 checks before any feature work:

- a query through Claude Code's SDK runs on your plan, with no extra usage;
- the request holds only what we pass.

## Results

Measured on the Mac with `npm run spike`, signed in with the plan, from the commit `fc11859`.

### Check 1: the plan (passes)

- The query answered: the result message has `subtype: success`, and `is_error` is false.
- No rate-limit message reports extra usage in use (`isUsingOverage` and `overageInUse` are not set).
- Fields that report the plan's state and the usage, by message type:
  - `rate_limit_event`: `rate_limit_info`;
  - `result`: `total_cost_usd`, `usage`, `modelUsage`, `stop_reason`, `credential_expires_at`;
  - `system`: `apiKeySource`, `served_by_anthropic`, `fast_mode_state`.
- Not recorded (U): the run printed the field names only. The values of `apiKeySource` and of `rate_limit_info` are not in this ADR yet. `apiKeySource` should read as a plan login, not an API key. The next run prints it.

### Check 2: what is sent (fails on one item)

The run sent three requests: one `HEAD` to the API's health path, and two `POST /v1/messages` calls.

- Passes: a request reached the proxy; the canary is in a logged request; our system prompt is in a logged request; the log holds no login header; no request holds the machine's name.
- **Fails: a request holds the home folder.** The second `POST /v1/messages` carries an environment block that Claude Code adds to its message list. It is not our system prompt, and `settingSources` is empty, so it does not come from settings. The block holds:
  - the working directory, which is the spike's empty folder, under the home folder;
  - whether the folder is a git repository;
  - the platform, the shell and the OS version.

  The first `POST /v1/messages` does not hold it.

## Consequences

- Check 2 does not pass yet. Ticket 02 stays `in progress`.
- The block is a machine detail, and architecture section 9 says the request holds no paths or machine details. Two ways forward, a decision for you (U):
  1. Find a Claude Code setting that leaves the environment block out, and run the spike again. The block is not in the SDK's options. Two candidates still to test: `CLAUDE_CODE_SIMPLE` (bare mode), and a preset system prompt, which the SDK's `excludeDynamicSections` option moves out of the system prompt, though it re-sends the block as the first user message.
  2. Change architecture section 9 to allow this block, which is an architecture decision and needs its own ADR. It would send the platform and OS version to Anthropic, and a working-directory path under your home folder.
- A check that passes with one request, and one that fails with the other, is not a pass: both must pass before ticket 06 (the gateway) builds on the SDK path (U).
- `npm run canary` runs the same checks again before each SDK update (architecture, section 3).
