# The nightly run: collecting, the numbers, and your ratings

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 28
**Slice:** 6 · **About:** 0.75 days · **Mac:** no
**Docs:** architecture sections 9 (Used by) and 14 (the run's steps 1 to 3)

## Why

Your ratings of how tasks were split are the data for research question 1, and the numbers are what the report starts with.

## What

- **Collect everything since the last run:** crashes first; tasks, calls and context manifests; binding and reading decisions, and your answers to questions; feedback; the app log's errors, timeouts and slow steps; the day's deploys; the coding transcripts, with their estimates once ticket 32 is in.
- **The numbers, in code:**
  - the `/stats` numbers;
  - per workflow: success, time, Claude tokens and estimated cost, tasks run in local mode, local time, and detector hits;
  - how often the local model agreed with code's reading, and how often it overruled it;
  - errors by code, and how long tasks took;
  - for coding tasks, the estimate against what each took.
- **Decomposition review:** each multi-step task as its tree, with where each step ran, the model, effort, time and tokens, and [👍] [👎] [Comment]. Ratings are stored with their task.

## Done when

- Tests on a synthetic day: the numbers; each tree; a rating and a comment stored with their task.
