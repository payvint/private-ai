# The service host: launchd, its sandbox, deploy, rollback, pause and status

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 06, 07, 08, 09
**Slice:** 0 · **About:** 0.5 days · **Mac:** yes
**Docs:** architecture sections 2 (Why a live copy, The service's own sandbox, Deploying and control, The dev copy, Setup, once) and 3 (Packaging); ADRs 1 and 4

## Why

The service runs all the time on the Mac, from a copy that doesn't change while you code, and Claude Code can deploy it, roll it back and pause it.

## What

- `src/host/`: the host, about 30 lines, that loads the extension through pi's SDK; the launchd template and the sandbox profile from spike C. `npm run setup` installs them.
- `src/extension/`: the extension starts the gateway with the local queue on localhost, and the task runtime. In pi in your terminal it only reads, and never polls Telegram.
- `npm run deploy`: runs the checks, builds, copies the build into `releases/<version>/`, copies the task file first, points `current` at the new release, and logs the deploy.
- The service sees a new release, finishes its current step and restarts on it. Tasks go on from their records.
- `npm run rollback`, `npm run pause` and `npm run resume`.
- `npm run status` reads `status.json` in the outbox, which the service writes through the public writer: the live version, uptime, the lanes, recent errors as codes, and the mode.
- The dev copy: `npm run dev` runs from the repo, with synthetic data in `.dev/` and a test bot. Its local calls wait in the local queue, or go to fake models if spike B found the sandbox blocks the queue.

## Done when

- On the Mac: a deploy, a crash (`kill -9`), a reboot, a rollback, a pause and a resume all behave as section 2 says, and `npm run status` shows them.
- The dev copy's local calls wait in the queue behind the service's.
- **Slice 0 is used on the Mac:** the service has run through a deploy, a crash and a reboot, with no unexplained errors in the app log.
