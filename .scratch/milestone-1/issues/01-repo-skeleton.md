# Repo skeleton: package, checks, CI, ADRs and glossary

**Type:** task
**Status:** done (2026-12-12)
**Blocked by:**
**Slice:** 0 · **About:** 0.5 days · **Mac:** no
**Docs:** architecture sections 3 (Versions), 17, 18 and 19; research section 7

## Why

Every later ticket is built on it. The checks gate each commit and each deploy (section 17), and the ADRs record the decisions from here on.

## What

- `package.json` for one pi package: Node 22, ESM, and the `pi` manifest with the extension's entry (pi's docs: packages.md).
  - Pinned to exact versions (section 3): pi (`@earendil-works/pi-coding-agent` 1.9.1 and the pi packages it needs), `@earendil-works/pi-durable` 1.9.1 and `@anthropic-ai/claude-agent-sdk` 0.3.341. If newer versions are out when this starts, pin the newest that pass the checks, and note it here.
  - Newer versions were out on 2026-12-12, and they pass the checks: pi 1.10.0 and pi-ai 1.10.0, pi-durable 1.10.0, and the SDK 0.3.346.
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

## Done (2026-12-12)

**Built**

- `package.json`: one pi package, Node 22 (`>=22.19.0 <23`, which pi 1.10.0 needs), ESM, and the `pi` manifest naming `src/extension/index.ts`. That entry is an empty extension for now.
- Pinned exactly: `@earendil-works/pi-coding-agent` 1.10.0, `@earendil-works/pi-ai` 1.10.0, `@earendil-works/pi-durable` 1.10.0 and `@anthropic-ai/claude-agent-sdk` 0.3.346. The dev tools are pinned too: TypeScript 6.0.3, Biome 2.6.10, Vitest 5.1.2, Stryker 10.1.1. `.npmrc` sets `save-exact` and `engine-strict`.
- TypeScript strict (with `noUncheckedIndexedAccess`), Biome's recommended rules with warnings failing, Vitest with V8 coverage.
- The checks, from the old repo, trimmed: `scripts/checks/` and `scripts/mutants.ts`, with their settings in `scripts/checks/checks.json`.
  - `npm run check` runs the typecheck, lint, tests with coverage (90% of statements per file) and CRAP per function (below 30). It prints one line per check. A failing command shows its last 30 lines; the full output goes to `reports/checks/<name>.log`.
  - `npm run check -- --mutation changed|all` adds Stryker on the critical core (90% per file). `npm run mutants -- <file>` runs one file.
  - Trimmed away: baselines and ratchets, the critical-line rule and its list of equivalent mutants (research, section 6: process outweighed product). The repo starts clean, so nothing needed recording.
- `src/config.ts`: every path to your data, the config, the outbox and the ollama URL comes from it. Three variables override the defaults: `PRIVATE_AI_ROOT`, `PRIVATE_AI_OUTBOX` and `PRIVATE_AI_OLLAMA_URL`. `vitest.config.ts` points them at a temporary folder and a closed port (9), and a test checks that.
- `.github/workflows/check.yml` and `.github/dependabot.yml` (weekly, `@earendil-works/*` in one group).
- `docs/adr/0001-…` to `0026-…`, each naming the sections it comes from, and `GLOSSARY.md`.

**Measured**

- `npm run check`: about 4 s (typecheck 2 s, lint 0.2 s, tests 0.6 s). 2 files, 100% of statements; 4 functions, none at or above CRAP 30.
- `npm run check -- --mutation changed`: about 7 s; `src/config.ts` scores 100% (52 mutants caught).
- `node_modules`: 764 MB, of which the SDK takes 329 MB (it bundles Claude Code) and the pi packages 81 MB. `npm audit --omit=dev`: no vulnerabilities.

**Different from the ticket**

- Newer versions of pi, pi-durable and the SDK (above).
- pi's packages doc asks that the packages pi supplies to extensions (`pi-coding-agent`, `pi-ai`) be peer dependencies with `"*"` and not in `dependencies`. So they are pinned exactly in `devDependencies`, and listed as `"*"` peers. pi-durable and the SDK are in `dependencies`. Ticket 10 decides how the release copy gets pi for the host.
- The critical core list starts with `src/config.ts`, `src/privacy/**` and `src/intake/**`. `src/config.ts` is in it because it keeps every path to your data in one place. Plan checks, local-mode switching, and the nutrition and plan-fitting math join as tickets 15, 20, 24 and 26 create their files.
- TypeScript 7 drops the compiler API that the CRAP check uses, so TypeScript is on 6.0.3.

## Comments

- 2026-12-12: Section 17 and ADR 22 say the whole core is mutation-tested once a week. This ticket's CI runs mutation only when a manual run chooses it, so the weekly run isn't there yet. A `schedule` in `check.yml` running `--mutation all` would add it. (U) whether you want it in CI or on the Mac.
- 2026-12-12: The push of branch `claude/ticket-01-repo-skeleton` ran CI, and the `check` run passed on the commit. A clean clone passed `npm ci` and `npm run check -- --mutation changed`.
- 2026-12-12: Answered by you: the weekly run goes in CI. `check.yml` now has a `schedule` (Mondays 04:17 UTC) that runs `npm run check -- --mutation all`. It has its own concurrency group, so a push cannot cancel it, and it gets the 90-minute timeout. A push still skips mutation, as the ticket says; ADR 22 and section 17 say changed core files are tested on each push, so that is still open (U). The schedule starts only once `check.yml` is on main. Measured locally on Node 26 (CI runs 22): `npm run check -- --mutation all` passes, 4.1 s for the mutation step.
- 2026-12-12: Correction to the Built section above. The `<23` limit is not pi's: pi 1.10.0 and pi-durable declare only `>=22.19.0`. The limit was ours, to match CI, which ran Node 22. The project now runs on Node 26: `package.json` requires `>=26`, and CI runs 26, as ADR 28 records. CI on Node 26 has not run yet (U).
