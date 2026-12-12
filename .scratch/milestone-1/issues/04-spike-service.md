# Spike C: the service's sandbox, launchd, pi, memory and pi-durable

**Type:** spike
**Status:** ready-for-human
**Blocked by:** 01
**Slice:** 0 · **About:** 0.5 days · **Mac:** yes; you reboot once and log in
**Docs:** architecture sections 2 (The service's own sandbox), 3 (Packaging, Task runtime), 5 (Compaction, as usual), 16 and 20 (checks 5 to 8); research section 5 (pi-durable); ADRs 1, 4 and 17

## Why

The service has to stay up by itself, keep out of `~/AI_Work`, and keep its tasks through crashes. If pi-durable fails here, our own runner replaces it before anything is built on it (ADR 17).

## What

- A stub host, about 30 lines, that loads a test extension through pi's SDK (`extensionFactories`), and the same extension in pi in your terminal.
- A sandbox profile and a launchd entry, as templates in `src/host/`, installed for the spike.
- Two pi-durable test tasks, with Node's SQLite, in a test task file under `~/PrivateAI/data/spike/`: one sleeping until a time, one waiting for an answer.

## Done when

- **Check 5: the service's sandbox and launchd.**
  - Under the profile, the host can't write into `~/AI_Work` except the outbox, and can't change its profile or its launchd entry.
  - It can serve on localhost (stubs of the local queue and the report page), and start a Python process from a copy in `~/AI_Work/private-ai-live/releases/` (your Garmin server, later).
  - launchd brings it back after `kill -9`, and after a reboot once you log in.
  - It restarts when `current` points at a new release.
- **Check 6: pi.** The extension loads in the SDK host and in pi in your terminal. `before_provider_request` and `message_end` fire for an ollama call. The `context` event can replace what a request sends. A per-model setting makes a local session compact at about 12k tokens.
- **Check 7: memory.** Memory use with the text model and a candidate vision model loaded together, recorded.
- **Check 8: pi-durable,** with Node's SQLite and under the profile:
  - a task sleeping until a time and a task waiting for an answer both survive `kill -9` and a restart;
  - the answer wakes the one, and the deadline the other;
  - a second answer to the same question is refused;
  - pi in your terminal reads the task file while the host writes it.
- Each result is in `docs/adr/0027-spike-results.md`. If check 8 fails, ADR 17 records the switch to our own runner, and ticket 08 changes with it.
- The spike's launchd entry and test files are removed; ticket 10 installs the real ones.
