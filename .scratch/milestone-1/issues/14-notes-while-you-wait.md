# Notes while you wait

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 13
**Slice:** 1 · **About:** 0.5 days · **Mac:** at the end
**Docs:** architecture section 4 (Notes while you wait); ADR 14

## Why

A note says what changed, and nothing repeats while a task only waits. If you see neither a reply nor a note after 10 minutes, the Mac is away.

## What

- **Working:** a note if the task hasn't replied 10 minutes after your message, and another every 10 minutes while it works, with the time so far and the current step: "Still working (20 min): step 3 of 5, researching on the web."
- **Blocked by another task:** one note if your task can't start or go on within a minute, such as "Blocked by the nightly run. I'll get back to you when it ends." When it goes on: "Working on your task now". Nothing in between.
- **Waiting for your answer:** no note; the question is the message.
- **Waiting for something outside:** one note that says what it waits for and how it will check (ticket 37 uses it).
- Each note is a new message, a reply to yours. The interval is a setting.
- When the Mac is back after being away, an overdue task sends its note at once.
- Jobs send no notes.
- **At night:** a switch that the nightly run turns on (ticket 28). From the start of the run until the morning report, no 10-minute notes are sent.

## Done when

- Tests with a fake clock: each kind of note at the right time, and none repeated while a task only waits.
- **Slice 1 is used on the Mac:** you log your weight from your phone for a day or two, with replies, notes and the trend.
