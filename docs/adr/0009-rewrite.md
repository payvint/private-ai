# ADR 9: The rewrite

**Status:** accepted, 2026-12-12
**From:** architecture, section 7 (The rewrite, Asking when unsure, Pattern detectors)

## Context

- General requests need Claude, but they often hold private details.
- A fixed list of private values is too blunt: an address can be private (your home) or public (your barbershop's).
- The old repo's pattern pre-filter caught only 7 of 48 private prompts on its own.

## Decision

- The rewrite is a local step with structured output: the public version of the request, placeholders such as `$H1` with a generic type only (date, number, place, person, document or text), the details it is unsure about, and whether Claude is needed at all. The map from placeholder to real value stays on the Mac.
- Placeholder names stay neutral, since a name like `$DIABETES` would itself leak.
- When unsure, it asks: "Is "X" private here?" with [Private] [Public] [Comment]. After a comment, it shows the public version it would send, with [Send] [Don't send] [Comment].
- Repeated answers for the same kind of detail become rule proposals in the nightly report, for your approval.
- Pattern detectors for card numbers, IBANs, emails, phone numbers and ID formats run on everything bound for Claude or the outbox, in log-only mode, until the data shows they are accurate.

## Consequences

- Details that let someone infer something remain a weak spot. The evaluation measures it, and asking you reduces it.
- A model with about 2B active parameters may leak too much. If so, a larger local model takes that one role.
