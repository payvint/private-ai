# The nightly run: starting, stopping, the 07:00 status and crashes

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 27
**Slice:** 6 · **About:** 1 day · **Mac:** at the end, for a real night
**Docs:** architecture sections 4 (The queue), 13 (Missed runs) and 14 (Starting it, Stopping it at any time, How it runs, While it runs, If it crashes, At 07:00); ADR 19

## Why

The nightly run has the Mac to itself while you sleep. You start it, you can stop it at any time, and a crash never loses the night.

## What

- **Starting.** The nightly job sleeps until your `/night` or 03:00, whichever comes first. The 03:00 start is skipped when a run has started since the last morning report. A Mac that wakes after 07:00 waits for the next night or your `/night`, and the report says the run was missed.
- **The run** is a task inside the service, with child tasks: collecting, the numbers, the analysis, the improvements, any evaluation runs, and the report. What it finds is saved as it goes.
- **While it runs:** the lanes' exclusive mode (ticket 07); a message you send gets its one blocked note, and "Working on your task now" when the run ends; the night switch for notes (ticket 14); proposals and questions go on the morning list.
- **`/night`:** the reply says what it will do and about how long, from the last nights' times. While the run is going, how far it is, with [Stop] [Comment]. After tonight's run, when it finished.
- **Stopping, at any time:** `/night stop`, or [Stop] on the `/night` reply, on the 07:00 status, or on the report page (ticket 31). It stops after its current short step; what's left is saved for the next night, and the messages waiting start at once. `/night` later picks up what's left.
- **At 07:00:** if it's done, when it finished. If not, what's done, what's left and about how long at tonight's pace, with [Continue] [Stop] [Comment]. The clock never stops the run; until you answer, it goes on, and the question closes if the run ends first.
- **Crashes:** the run goes on from its last checkpoint after launchd restarts the service. The crash goes to the app log with the step and the trace. The crash is analyzed first, as the first problem. A trace that crashes the run twice is skipped and listed. The 07:00 status and the report say when it crashed and what was skipped.
- The nightly backups run at the start (ticket 05).

## Done when

- Tests with a fake clock and the fake model: `/night` and 03:00, and the skip; a stop mid-run, and `/night` picking up what's left; each 07:00 choice; a crash that resumes with the crash first; a trace that crashes twice is skipped.
- On the Mac: one real night, with a stop and a pick-up.
