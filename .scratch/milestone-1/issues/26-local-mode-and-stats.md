# Local mode, the extra usage limit, and `/stats`

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 25
**Slice:** 5 · **About:** 0.5 days · **Mac:** at the end
**Docs:** architecture section 8 (Local mode, `/stats`); ADR 3; the risk "Local-mode quality"

## Why

Claude is optional. When it isn't available, you still get an answer, from the local model, marked as such.

## What

- **Claude counts as unavailable when:**
  - the service's monthly cap is reached;
  - your plan's 5-hour limit is reached, or its weekly use passes the share you set (a setting, such as 80%);
  - Claude can't be reached, such as with no internet or an expired login;
  - the SDK reports extra usage in use beyond your extra usage limit: a setting in dollars a month, 0 for you, so the first call that reports extra usage in use switches to local mode. Above 0, the estimated cost of those calls is added up for the month.
- **In local mode** every task runs on the local model: a general request in one local session, with the local ops as tools; a plan designed locally (ticket 20); web steps skipped, and the answer says it had no web lookup. Replies end with "(local)".
- **Coming back:** by itself, when the limit resets or the month turns.
- `/stats` in Telegram, and in pi in your terminal, read-only: the numbers of section 8.
- The mode, why, and until when, in `npm run status`.

## Done when

- Tests with the fake SDK reporting each condition: the switch, the "(local)" mark, and the return.
- **Slice 5 is used on the Mac:** general requests answered with Claude's plans, and one day forced into local mode.
