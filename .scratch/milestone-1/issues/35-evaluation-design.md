# Can slip: the evaluation design

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 33
**Slice:** 9 · **About:** 0.5 days · **Mac:** no
**Docs:** architecture section 15; research sections 2 and 3; ADR 21

## Why

The sets are designed first, for your review. Nothing comes from the old repo's sets.

## What

- `docs/evals/design.md`, short. For each set of section 15 (workflow or not, reading, follow-ups, privacy leaks, decomposition, nutrition and training plans):
  - what it measures;
  - how its cases are written: synthetic, each with its expected result;
  - how big it must be, such as 299 cases with no leak to claim a leak rate under 1%;
  - how it is scored: by code where the right answer is known, and by a judge model for the rest.
- Public sets, such as PUPA and PrivacyLens, are checked for content and license before any use, and the check is recorded.

## Done when

- The design is in the repo, and you've approved it, with your comments recorded here.
