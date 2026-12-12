# ADR 13: Training plans and activities

**Status:** accepted, 2026-12-12
**From:** architecture, sections 7 (What Claude sees), 11 (Training log, Training plan) and 21 (questions 3 and 4); research, section 4

## Context

- Designing a training plan is public work that Claude does well, but your history is private.
- Your watch syncs through Garmin's cloud.

## Decision

- Code builds a training brief on the Mac: your goal, the race type, distances and paces, and your previous plans and how you did them, by week.
- Dates, heart rate, health notes and places stay private. Your fitness trend goes only as improving, flat or declining, worked out by code on the Mac.
- The fields Claude may see are a setting you approve. Anything else in a request, such as a sore knee, goes through the usual question.
- Claude designs the plan in a plan schema, or the local model does in local mode. Code validates it and fits it on the Mac: dates, heart-rate zones and training days.
- After your approval, code sends it to your watch through your Garmin server.
- Activities are read through the server's read tools once it has them. Until then, training works from what you write.
- Garmin's cloud is an accepted exception, like Telegram. Claude never sees what passes through it.

## Consequences

- Paces, distances and the race type, week by week, describe you as a runner, though not who you are. The fields are a setting you can narrow.
- Garmin access is unofficial and can break. Training then falls back to what you write. The server needs garminconnect 0.3.0 or later.
