# ADR 3: Local mode

**Status:** accepted, 2026-12-12
**From:** architecture, section 8 (Local mode)

## Context

- Your plan has a 5-hour limit and a weekly limit, shared with your coding.
- Claude can also be out of reach: no internet, or an expired login.
- You want an answer to every message, even then.

## Decision

- Claude is optional. Claude counts as unavailable when:
  - the service's monthly cap is reached;
  - your plan's 5-hour limit is reached, or its weekly use passes the share you set;
  - Claude can't be reached;
  - extra usage goes past its limit. The limit is a setting in dollars a month. Yours is 0, so the first call that reports extra usage in use switches to local mode.
- Then every flow runs on the local model alone:
  - a general request is answered in one local session, with the local operations as tools;
  - a training plan is designed by the local model in the same schema, and code checks and fits it as usual;
  - steps that need the web are skipped, and the answer says so.
- Replies made in local mode end with "(local)".
- Claude steps come back by themselves when the limit resets or the month turns.

## Consequences

- The service keeps answering, with weaker answers. Your ratings of local-mode replies measure how much weaker, and so what Claude adds (research question 1).
- Every flow needs a local path, and the tests cover it.
- Local mode reads the plan's state from what the SDK reports on each call. The spike records which fields those are.
