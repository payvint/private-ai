# Milestone 1: you stop logging to Claude

**Status:** ready (2026-12-12)
**Docs:** `docs/brief.md` (v11), `docs/architecture.md` (v8) and `docs/research.md`, all approved on 2026-12-12. This spec doesn't repeat them. It splits milestone 1 into the tickets in `issues/`, in the order of architecture section 20.

In the docs and the tickets, "you" is the user: the person whose Mac, phone and data these are.

## The milestone is done when

- Food (typed), weight and training are logged through Telegram and kept on the Mac, with replies whose numbers code has checked.
- Training plans are designed by Claude from your training brief, fitted on the Mac, sent to your watch after your approval, and compared with what you did.
- Messages sent while the Mac was off are handled in order when it's back.
- Every request runs as a task with a context built by code, and a task that takes long sends notes.
- You code on it with `pai-code`, which can deploy the service but can't read your data.
- When Claude's limits are reached, every message still gets an answer from the local model, marked "(local)", and `/stats` shows where the limits stand.
- `/feedback` and the nightly run work: `/night` or 03:00, a stop at any time, the 07:00 status, and the morning report in Telegram and on the page on your Mac, with proposals that include fixes for the errors in the app log.
- Every model call is logged, and the nightly report shows how each task was split, for you to rate.
- Then, as time allows, in this order: food photos, the evaluation design and first sets, activities from Garmin, starting from your files.

## How the tickets work

- **Vertical slices, one at a time.** Each slice is used on the Mac before the next starts, so the first ticket of a slice is blocked by the last ticket of the slice before. The last ticket of each slice says how it is used.
- **The spike first.** Tickets 02 to 04 run the eight checks of section 20 on the Mac before any feature work. Tickets whose design doesn't depend on the results, such as the store (05) and the nutrition database (15), can be written meanwhile.
- **If a check fails,** the design changes where the architecture says it would (for example our own runner instead of pi-durable, ADR 17). The affected tickets are updated, and the change is recorded in an ADR.
- **Where they run.** "Mac: yes" needs real models, your logins, the sandbox or launchd throughout. "At the end" is built anywhere, also in a cloud session with fake models, and finished on the Mac. "No" never needs it.
- **Every ticket ends** with `npm run check` passing and a commit. Tests use fake models and temporary databases, never your data (section 17).
- **Estimates** are work days, from section 20: 20.5 days before the parts that can slip, and 27 with all of them.
- **Three parts can move after the milestone** if it runs long, about 1.5 days together: the coding estimate (ticket 32), the bug-fix proposals (ticket 30) and the history in the training brief (ticket 19).
- The conventions for the files are in `docs/agents/issue-tracker.md`.

## Tickets

| # | Ticket | Slice | Days | Mac | Blocked by |
|---|---|---|---|---|---|
| 01 | Repo skeleton: package, checks, CI, ADRs and glossary | 0 | 0.5 | no | – |
| 02 | Spike A: Claude Code's SDK on your plan, and what is sent | 0 | 0.25 | yes | 01 |
| 03 | Spike B: Claude Code's configuration for private-ai, and tooling in its sandbox | 0 | 0.5 | yes | 01 |
| 04 | Spike C: the service's sandbox, launchd, pi, memory and pi-durable | 0 | 0.5 | yes | 01 |
| 05 | The store, the call log and the app log | 0 | 0.5 | no | 01 |
| 06 | The model gateway: clients, labels, caps and the public writer | 0 | 0.5 | at the end | 02, 05 |
| 07 | The two lanes, and the one local queue for the Mac | 0 | 0.25 | no | 04, 06 |
| 08 | The task runtime over pi-durable | 0 | 0.25 | no | 04, 05 |
| 09 | Claude Code's configuration for private-ai, and `npm run setup` | 0 | 0.25 | at the end | 03 |
| 10 | The service host: launchd, its sandbox, deploy, rollback, pause and status | 0 | 0.5 | yes | 06, 07, 08, 09 |
| 11 | Telegram: polling, order, pairing, replies and buttons | 1 | 0.75 | at the end | 10 |
| 12 | Intake: binding, reading checked by the local model, questions and splitting | 1 | 0.75 | no | 11 |
| 13 | Replies with the number check, and weight end to end | 1 | 0.5 | at the end | 12 |
| 14 | Notes while you wait | 1 | 0.5 | at the end | 13 |
| 15 | The nutrition database from USDA's data | 2 | 0.75 | at the end | 01 |
| 16 | Food from text | 2 | 1.25 | at the end | 14, 15 |
| 17 | Training log from text | 3 | 0.75 | no | 16 |
| 18 | Training evaluation: similar sessions and the goal | 3 | 0.75 | at the end | 17 |
| 19 | The training brief, and the fields Claude may see | 4 | 0.75 | no | 18 |
| 20 | Training plans: the schema, the design and the fit | 4 | 0.75 | at the end | 19 |
| 21 | Plan preview, approval, and the push to your watch | 4 | 0.5 | at the end | 20 |
| 22 | Evaluation against the plan | 4 | 0.5 | at the end | 21 |
| 23 | The rewrite, privacy questions and detectors | 5 | 0.75 | at the end | 22 |
| 24 | General requests: Claude's plan, the checks and the runner | 5 | 0.75 | at the end | 23 |
| 25 | The context builder for every moment, and the compaction settings | 5 | 0.5 | no | 24 |
| 26 | Local mode, the extra usage limit, and `/stats` | 5 | 0.5 | at the end | 25 |
| 27 | The scheduler, `/jobs` and `/feedback` | 6 | 0.5 | no | 26 |
| 28 | The nightly run: starting, stopping, the 07:00 status and crashes | 6 | 1 | at the end | 27 |
| 29 | The nightly run: collecting, the numbers, and your ratings | 6 | 0.75 | no | 28 |
| 30 | The nightly run: analysis trace by trace, problems, proposals and approvals | 6 | 1 | at the end | 29 |
| 31 | The morning report, and the report page on your Mac | 6 | 0.75 | at the end | 30 |
| 32 | `pai-code task`: the brief, the estimate and the coding table | 7 | 1 | at the end | 31 |
| 33 | `/tasks` and `/feedback` in Claude Code | 7 | 0.5 | at the end | 32 |
| 34 | Can slip: food photos | 8 | 1.5 | yes | 33 |
| 35 | Can slip: the evaluation design | 9 | 0.5 | no | 33 |
| 36 | Can slip: the first evaluation sets and the runner | 9 | 2 | at the end | 35 |
| 37 | Can slip: activities from Garmin | 10 | 1 | yes | 33 |
| 38 | Can slip: starting from your files | 11 | 1.5 | at the end | 33 |

Slices 0 to 7: 20.5 days. Slices 8 to 11, which can slip in that order, photos first and your files last: 6.5 days.

## After milestone 1 (not in tickets yet)

In this order (section 20):

1. Replays for the nightly proposals, with up to 3 versions of each fix, and Claude replays for your approval.
2. The weekly review on Sunday night, with next week's trainings planned from your history.
3. Your foods.
4. Proposals for new workflows.
5. Learning from your Claude chat.
6. Whatever slipped.
7. The context experiment: ranked memory, digests and rebuilt mode, each against the baseline.
8. Designs B, C and D, then the comparison: the first study for the blog.
