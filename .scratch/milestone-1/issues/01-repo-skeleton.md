# Repo skeleton: package, checks, CI, ADRs and glossary

**Type:** task
**Status:** ready-for-agent
**Blocked by:**
**Slice:** 0 · **About:** 0.5 days · **Mac:** no
**Docs:** architecture sections 3 (Versions), 17, 18 and 19; research section 7

## Why

Every later ticket is built on it. The checks gate each commit and each deploy (section 17), and the ADRs record the decisions from here on.

## What

- `package.json` for one pi package: Node 22, ESM, and the `pi` manifest with the extension's entry (pi's docs: packages.md).
  - Pinned to exact versions (section 3): pi (`@earendil-works/pi-coding-agent` 1.9.1 and the pi packages it needs), `@earendil-works/pi-durable` 1.9.1 and `@anthropic-ai/claude-agent-sdk` 0.3.341. If newer versions are out when this starts, pin the newest that pass the checks, and note it here.
- TypeScript, strict. Biome with its recommended rules, where warnings fail. Vitest with V8 coverage.
- The checks, brought over from the old repo, `personal-ai`, and trimmed (research section 7): `scripts/checks/`, `scripts/mutants.ts`, and the vitest, stryker and biome configs.
  - `npm run check` runs the typecheck, lint, tests with coverage, and CRAP per function, and prints a short summary for Claude to read.
  - `npm run check -- --mutation changed|all` adds mutation testing on the critical core: the privacy boundary and the public writer, binding and reading, plan checks, local-mode switching, and the nutrition and plan-fitting math. The list is config; paths join it as their folders appear.
  - `npm run mutants -- <file>` runs one file.
- The test setup: every path to your data, the config and the outbox comes from one config module, and the tests point it at a temporary folder. The ollama URL points at a closed port, so no test can reach a real model or `~/PrivateAI`.
- `.github/workflows/check.yml`: `npm ci` and `npm run check` on every push, with mutation skipped unless a manual run chooses `changed` or `all`.
- `.github/dependabot.yml`: weekly npm updates, with pi and pi-durable in one group (section 3).
- `docs/adr/0001-…` to `0026-…`: one file per decision of section 19, with its context and consequences from the sections it names. Status: accepted, 2026-12-12. Tickets 02 to 04 add ADR 27, the spike's results.
- `GLOSSARY.md`: the words the docs use, one short entry each, such as task, step, plan, workflow, op, lane, local queue, moment, manifest, label, placeholder, rewrite, local mode, release, outbox, trace, finding, problem, proposal, Claude replay, coding task, the nightly run and the report page.

## Done when

- On a clean clone, `npm ci` and `npm run check` pass, with one first test.
- A push runs CI, and its result shows on the commit.
- `npm run check -- --mutation changed` works.
- The 26 ADRs and the glossary are in, and each ADR names the architecture section it comes from.

## Not in this ticket

- Product code. Folders under `src/` appear with the tickets that need them.
- The fake models: they come with the gateway (ticket 06).
