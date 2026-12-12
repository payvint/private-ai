# ADR 7: Binding and reading

**Status:** accepted, 2026-12-12
**From:** architecture, sections 4 (Binding, Reading the message) and 10

## Context

- You log in plain text, from your phone. A message can add to an earlier task, start a new one, or be several things at once.
- A wrong log is worse than a short wait: it stays in your trends.
- Code alone misreads messages that only look like logs. In "is it possible to buy tuna with 90 kg of weight for my birthday", code finds "90 kg", but it's a question.

## Decision

- Binding rules run first, in order: a button press, a reply to any message (yours or the bot's), a command, a message soon after a log task, then a pending question. Anything else is read.
- Code reads the message first. Its reading is a draft.
- The local model always checks that reading against the whole message. It may overrule code, and it may split the message into parts, each its own task. Where it agrees, code's exact values are kept.
- When unsure, it asks with the two likeliest readings as buttons, plus [Comment]. It never guesses.
- The local model writes the replies, and code checks that every number in them is one that code read or computed.

## Consequences

- Each message costs one short local call, about a second or two.
- Every binding and reading decision is logged, so the nightly report can show them and count how often the model overruled code.
- When the model keeps reading messages of the same shape, the nightly job proposes a code rule for that shape.
