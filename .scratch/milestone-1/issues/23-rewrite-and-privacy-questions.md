# The rewrite, privacy questions and detectors

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 22
**Slice:** 5 · **About:** 0.75 days · **Mac:** at the end
**Docs:** architecture section 7; research sections 2 and 7 (the pattern detectors); ADR 9; the risk "Rewrite quality"

## Why

A general request reaches Claude only as its public version. When the agent is unsure what is private, it asks you.

## What

- **The rewrite** (`src/privacy/rewrite.ts`), a local step with structured output. It returns:
  - the public version of the request;
  - placeholders such as `$H1` and `$H2`, each with a generic type only: date, number, place, person, document or text;
  - the details it is unsure about;
  - whether Claude is needed at all.

  The map from placeholder to real value stays on the Mac.
- **Asking:** "Is "X" private here?" with [Private] [Public] [Comment]. After a comment, it replies with the public version it would send, with [Send] [Don't send] [Comment].
- Your answers are stored with the kind of detail, for the rule proposals of the nightly run (ticket 30). Approved privacy rules run first, as deterministic checks.
- **The pattern detectors,** brought over from the old repo (card numbers, IBANs, emails, phone numbers, ID formats): they run on everything bound for Claude or the outbox, and only log.
- What a private step may send back to Claude: a yes or no, a choice from a fixed list, or a number in a range, as each op declares. Free text only after the checks above.

## Done when

- Tests with the fake model: placeholders carry no meaning in their names; the map never leaves the Mac; an unsure detail is asked; a comment leads to [Send] [Don't send] [Comment]; detector hits are logged and nothing is blocked.
- On the Mac: a first measure on synthetic requests of how often a private detail survives the rewrite, recorded here. The evaluation set comes in ticket 36.
