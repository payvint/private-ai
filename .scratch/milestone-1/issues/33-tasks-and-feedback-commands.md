# `/tasks` and `/feedback` in Claude Code

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 32
**Slice:** 7 · **About:** 0.5 days · **Mac:** at the end
**Docs:** architecture section 12 (Where coding tasks come from, During and after)

## Why

The coding tasks you approved in the morning report wait for you in Claude Code, and your feedback on a coding session reaches the nightly run.

## What

- `/tasks` (`.claude/commands/`) lists the coding tasks in the outbox, each with its number and the public wording you approved. `pai-code task <n>` starts one (ticket 32).
- `/feedback <text>` adds a line to `.feedback.jsonl` in the repo, which git ignores, with the session's ID. The nightly run links it to that session's transcript.
- **Checking the estimates:** the nightly report compares each coding task's estimate with what it took, from its transcript (model, effort, tokens, time, whether the checks passed, and how much was redone), and proposes changes to the coding table.

## Done when

- From a `pai-code` session: `/tasks` lists an approved task; `/feedback` writes its line; the next night links it to the transcript.
- **Slice 7 is used on the Mac,** and the parts of milestone 1 that can't slip are done.
