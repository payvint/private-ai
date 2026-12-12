# Intake: binding, reading checked by the local model, questions and splitting

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 11
**Slice:** 1 · **About:** 0.75 days · **Mac:** no (tried on the Mac in ticket 13)
**Docs:** architecture sections 4 (Binding, Reading the message) and 5 (The starting context, One builder, for every moment); ADRs 6 and 7

## Why

A wrong log is worse than a short wait: it stays in your trends. So code reads each message first, and the local model checks that reading every time.

## What

- `src/intake/binding.ts`: the six rules of section 4, in order: a button; a reply to any message, yours or the bot's (if that message became several tasks, the one it fits, or a question); a command; a message within 10 minutes of a log task, if its workflow can read it; the one task waiting for your answer, if it asked within 10 minutes; else reading. Every decision is logged.
- `src/intake/reading.ts`: code reads first, and its reading is a draft: a weight with its unit, an exercise you've logged before with its numbers, food names found in the nutrition database as hints.
- **The local model's check, every time.** It gets the whole message and code's draft, and returns the whole reading, through ollama's JSON schema mode: the parts, each with a kind from the fixed list (weight, food, training, training plan, question or request, feedback); for each part code read, whether code was right; and how sure it is.
  - Where it agrees, code's exact values are kept. Code checks the result against the schema. Every overrule is logged.
- **When it isn't sure, it asks,** with the two likeliest readings as buttons, plus [Comment]. A reading can be a split. The local model reads a comment as your answer.
- Each part becomes its own task, and each task replies to your message.
- **The context builder's first two moments,** used by every model call from here on: *start* (rules, tools, what the workflow needs, lessons, the task brief, and the goal last) and *resume* (rebuilt from the task record after your answer or a restart). Each built context is logged with its manifest. Ticket 25 adds the strategies and the other two moments.

## Done when

- Tests with the fake model:
  - each binding rule, in order;
  - "is it possible to buy tuna with 90 kg of weight for my birthday" ends as a question, with the overrule logged;
  - "2 eggs and toast, is that enough protein?" asks, with [log the meal and answer the question] [only answer the question] [Comment];
  - a manifest is logged for each built context, and a resume rebuilds from the record.
