# Training log from text

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 16
**Slice:** 3 · **About:** 0.75 days · **Mac:** no
**Docs:** architecture sections 4 (Reading the message) and 11 (Training log)

## Why

You log trainings as plain text. They feed the evaluations, the training brief and, later, the weekly review.

## What

- Code reads what it can, such as "pull ups 10, 10, 10" or "easy run 10 km, 55 min, HR 142": the sport or exercise, sets and reps, distance, time, pace and heart rate. An exercise you've logged before is matched by name.
- The local model checks and completes the reading, as for every message (ticket 12).
- The training is stored with what you wrote about how it felt.
- Until ticket 18, the reply says what was stored. `/train` is the optional shortcut.

## Done when

- Tests with the fake model on many shapes: strength sets, runs and rides, with and without heart rate or pace, and a training mixed with a question, which is split.
- The stored rows hold what code read, with the model's corrections logged.
