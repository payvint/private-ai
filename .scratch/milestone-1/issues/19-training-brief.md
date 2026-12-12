# The training brief, and the fields Claude may see

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 18
**Slice:** 4 · **About:** 0.75 days · **Mac:** no
**Docs:** architecture sections 7 (What Claude sees, per flow) and 11 (Training plan, steps 1 and 2); ADR 13

## Why

Claude designs your plans from this brief, built on the Mac, so it sees how you train but not who you are.

## What

- The `training.brief` op: your goal and race type, the current plan, your previous plans, and how you did, from your logs (and from Garmin activities once ticket 37 is in):
  - by week: sessions planned and done, distance, the long run, the key sessions with their target and actual pace, and the share of time in the target zone;
  - the last two weeks session by session.
- **The fitness trend,** in code: your heart rate at a given pace over recent weeks becomes one word, improving, flat or declining.
- Dates become week numbers.
- **The fields Claude may see** are a setting, shown to you for approval: the goal and the race type, weeks to go, sessions per week, your level, distances and paces, and the trend's word. Those fields pass the gateway as public; everything else stays private.
- **The rewrite for plan requests:** the local model writes your request around the brief, with only those fields. A detail that seems to matter, such as a sore knee, is asked with [Private] [Public] [Comment], through the questions of ticket 12. The general rewrite comes in ticket 23.

## Done when

- Tests on synthetic logs: the weekly sums; the trend's word; no date, heart-rate value, health note, place or text you wrote in the public brief; a field turned off in the setting never appears.

## Can move after milestone 1

- The history in the brief (previous plans and how you did), if the milestone runs long (section 20).
