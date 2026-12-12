# Plan preview, approval, and the push to your watch

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 20
**Slice:** 4 · **About:** 0.5 days · **Mac:** at the end
**Docs:** architecture sections 3 (Garmin client) and 11 (Training plan, steps 6 to 8; Where it lives); research section 5 (Your Garmin server); ADR 13

## Why

Nothing reaches your watch without your approval, and your comments change the plan on the Mac where they can.

## What

- **The preview** in Telegram, with [Approve] [Deny] [Comment].
  - A comment such as "move the long run to Sunday" changes the fit, on the Mac.
  - A change to the structure goes back to Claude, through the rewrite.
- **The Garmin client** (`src/ops/garmin/`): starts your server from `~/AI_Work/Garmin_ConnectIQ` and calls its tools through an MCP client: `push_workout` and `schedule_workout` put the plan on the watch, `list_workouts` checks it arrived, and `delete_workout` removes the workouts of a plan it replaces.
- The approved plan is stored, for the evaluations and the weekly review.
- The server is set up for the service only; Claude Code's configuration denies it (ticket 03).

## Done when

- Tests with a fake MCP server: push, schedule, the check, and a replaced plan's workouts deleted.
- On the Mac: a synthetic one-week plan reaches your watch, and is then removed.

## Notes

- Here the service starts the server from its own folder. Ticket 37 moves it to a copy made at each deploy, before Claude Code changes the server.
- Check the server's garminconnect version first. If it is older than 0.3.0, the upgrade from ticket 37 comes here, since the push needs a login that lasts (the risk "Garmin access is unofficial").
