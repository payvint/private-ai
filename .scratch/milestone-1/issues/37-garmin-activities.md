# Can slip: activities from Garmin

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 33
**Slice:** 10 · **About:** 1 day · **Mac:** yes; you log in to Garmin once if the upgrade needs it
**Docs:** architecture section 11 (Training log: Activities from Garmin; The two read tools; Where it lives); research section 4; ADR 13; the risk "Garmin access is unofficial"

## Why

When you say you've finished, the training is evaluated from what your watch recorded, with what you said about how it felt.

## What

- **In your server,** in `~/AI_Work/Garmin_ConnectIQ`, outside this repo:
  - garminconnect 0.3.0 or later; after the upgrade you log in once more, and the token is saved in `~/.garminconnect`;
  - `list_activities(date)` and `get_activity(id)`, as section 11 describes, with tests there.
- **Setup checks** that the server's folder holds no login token, `.env` file or saved activities.
- **A copy at each deploy:** `npm run deploy` copies the server into the release, and the service starts it from there (ticket 21 started it from its folder).
- **The training flow with activities:** "done", or a reply to the day's workout, lists today's activities. It picks the one linked to the planned workout, or else the one that matches by sport and time, or it asks. It reads the details (laps, time in zones, strength sets, each step's result) and stores them with what you wrote.
  - If the workout isn't in Garmin Connect yet, it checks every 2 minutes for up to 30 minutes, with one note (ticket 14), and then asks you.
- The evaluation adds time in each zone and each step's result (ticket 22).

## Done when

- Tests with a fake MCP server: picking the activity; waiting, with its one note; asking when it's still missing.
- On the Mac: a real workout is evaluated with its activity.
