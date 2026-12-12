# The nightly run: analysis trace by trace, problems, proposals and approvals

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 29
**Slice:** 6 · **About:** 1 day · **Mac:** at the end, for a real night
**Docs:** architecture sections 9 (The app log), 12 (Where coding tasks come from) and 14 (the run's steps 4 to 6 and 9); ADRs 19 and 24

## Why

This is how the agent improves itself: one pass over the day's traces, the same problem grouped across tasks so one fix serves them all, and nothing changes without your approval.

## What

- **Analysis, one trace at a time,** by the local model. A trace is one task: its steps and calls, your feedback and corrections, and its errors in the app log. For each trace it records findings and moves on; it never stops to fix anything.
  - Each finding has a kind from a fixed list, such as a misreading, a wrong plan, a slow step, an error, or a request that keeps coming back. It names the workflow, the step, and the item: a lesson, an instruction, a reading rule or a place in the code.
- **Problems:** code groups the findings of the same kind, step and item into one problem, with all its traces, ordered by how many traces they hit, crashes first.
- **Proposals,** one per problem:
  - code changes, worded publicly; bug fixes from the app log show the error, how often it happened, the tasks it hit, and a likely cause;
  - memory edits: small edits with IDs and counters, never rewrites;
  - reading rules, for messages of the same shape;
  - privacy rules, from your repeated answers (ticket 23);
  - changes to what is sent to Claude.

  Each has [Approve] [Deny] [Comment]. A comment revises it, and the new version comes back for approval.
- **After approval:** memory edits and rules are applied by code, as new versions. Code changes and bug fixes go to the outbox as coding tasks, through the public writer, in the public wording you approved. Nothing else changes.
- Not in milestone 1 (section 20): replays and up to 3 versions of a fix, Claude replays, and proposals for new workflows.

## Done when

- Tests on a synthetic day with the fake model: findings recorded per trace; ten traces with the same misreading make one problem; a crash comes first; an approved memory edit is a new version; an approved code change appears in the outbox in its public wording, and private text is refused there.
- On the Mac: a real night's proposals, approved or denied in Telegram.

## Can move after milestone 1

- The bug-fix proposals from the app log, if the milestone runs long (section 20).
