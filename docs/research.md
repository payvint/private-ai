# private-ai: research (2026-12-12)

This is the evidence behind `architecture.md`. Each section ends with what it means for the design. Sources are at the end.

Most papers were read through search summaries, because the research environment could not open arxiv.org or most sites. Numbers marked (U) are unverified, and several 2026 sources are preprints.

## Summary: what the research changes

1. **Build each task's context from a small fixed core, and let the model fetch more when it needs it.**
   - Never pre-stuff the context.
   - Small models lose accuracy quickly as the context grows, so the local model starts with 3 to 4 thousand tokens.
   - Inside a task, the session compacts as usual. The local model's sessions compact early, at about 12 thousand tokens, which pi allows per model.
   - Building the context more tightly, up to rebuilding it before every request, is an experiment, measured against that baseline.
   - So the builder is made for every moment of a task from the start: a step's start, its resume, its compaction point, and each request.
2. **A task waiting for your answer is a record on disk, not an open session.** Resuming rebuilds the context from that record.
3. **Follow-up messages are bound to their task by rules first.**
   - The rules are, in order: a Telegram reply-to, a pending question, and recency with a type check.
   - A model handles only what the rules leave over. When unsure, it asks.
   - A reply works on any earlier message, yours or the bot's, so replying is always the sure way to add to a task.
4. **Claude plans over neutral, typed placeholders and a list of local operations.**
   - It sees `$H1: date`, never the date itself.
   - Code, not Claude, checks where each step runs.
5. **Only small values flow back from private steps to Claude:** yes/no, a choice from a list, or a number in a range. Free text goes back only after a check.
6. **The rewrite decides per detail, by context: a placeholder, a vaguer version, or nothing.**
   - Your home address and a shop's public address are the same kind of value with different answers.
   - No public benchmark covers private/public step placement, so we build that set ourselves.
7. **Nutrition: the model reads the items and portions; a nutrition database supplies the numbers.** Model-only estimates are weak.
8. **Memory and instructions change by small edits you approve,** each with an ID and a usefulness counter. Nothing is regenerated wholesale.
   - Writing a few versions of a change from what went wrong, trying them, and keeping the best works with few runs (GEPA).
   - Requests that repeat can become reusable workflows (Agent Workflow Memory).
9. **The rewrite quality of our local model must be measured early.**
   - Our model has about 2B active parameters. That is near the size where local-cloud collaboration stopped working in the Minions study (below 3B).
   - PAPILLON's 8B local model still leaked 7.5% of private details.
   - A larger local model for the rewrite step stays an option.
10. **pi 1.9.1 hosts the agent as an extension; Claude goes through Claude Code.**
    - pi offers in-memory sessions per task, per-call context replacement, model and thinking level per session, native MCP, and request-level hooks for logging.
    - An extension can run without a terminal: pi's SDK loads extensions into our own process. So the always-on service is pi hosting our extension, with no fork.
    - pi has no background mode of its own. launchd keeps that process running, so no other extension is needed.
    - pi's own repository has a durable runtime, pi-durable 1.9.1. Its task layer fits our tasks closely: steps saved as checkpoints, sleeps until a time or until your answer, child tasks that stop together, and recovery after a crash or a deploy. It is experimental and large. After this review, you chose it over building our own runner, used behind a thin interface of our own (section 5).
    - One gap to test first: whether the logging hooks fire for ollama calls. Several sessions in one process are still undocumented, so local model steps run one at a time. Claude steps get a lane of their own, since each runs in its own Claude Code process and waits on the network.
    - pi's changelog says Claude used through pi on a subscription is billed per token as extra usage, which you don't have.
    - Claude Code's SDK runs Claude Code itself, on your plan. Its options strip Claude Code's tools, settings and system prompt, so a step's context is the one we build.
11. **One macOS account is enough.**
    - Claude Code's sandbox can deny your whole home folder and allow one folder back, `~/AI_Work`, for everything a coding session runs. So coding needs no second account.
    - An allowed-back folder beats a denied one, so your data must sit outside it, in `~/PrivateAI`.
    - Claude Code's configuration can move to a folder of its own (`CLAUDE_CONFIG_DIR`), so coding on private-ai gets its own rules while your usual Claude Code stays as it is.
12. **One SQLite database can hold all private state.**
    - Node 22's built-in SQLite has what the memory needs: transactions, a reader beside the writer (WAL), JSON functions, ranked full-text search, online backups and extensions. All of it was checked by running it.
    - Atomic changes matter most: a crash or a restart never leaves half a task.
13. **Garmin activities can be read** through the same unofficial Garmin Connect access your server uses to push workouts.
    - The maintained library, garminconnect, has a method for every detail the evaluation needs, down to the result of each workout step.
    - garth, the older one, no longer logs in.
14. **Your Claude chat is a dataset,** from claude.ai's data export. Each message comes with its sender and its time. Read on the Mac, it yields lessons, reading rules, better instructions and new workflows, all as proposals, and a private test set.
15. **The Minions study fits the new design D:** Claude leads and sees the request, and only the local model reads the private data.

## 1. Building the context for each task (research question 2)

**Findings**

- **Context is a budget.** Aim for the smallest set of high-signal tokens. Anthropic names four tools:
  - compaction;
  - notes kept in external memory;
  - sub-agents with their own context;
  - fetching information just in time.
- **Progressive disclosure.** Load a one-line index of skills at the start, and a skill's body only when it is needed (Anthropic, Agent Skills).
- **External memory plus pruning pays.**
  - Context editing cut tokens by 84% in a 100-turn evaluation.
  - The memory tool plus context editing improved results by 39% (Anthropic, vendor numbers).
- **Long context hurts, and small models suffer most.**
  - Reliability falls as input grows, on 18 models (Chroma, context rot).
  - The middle of a long context is recalled worst (Lost in the Middle).
  - Small models drop sharply with length: one study reports 3–4B models losing 15 to 29 points (U).
- **Manus:**
  - Keep the prompt prefix stable so the cache works.
  - Use files as memory.
  - Repeat the goal at the end of the context.
  - Leave errors visible.
- **Cognition: one writer per task.** Parallel writers make conflicting decisions.
- **Memory types (CoALA):**
  - working memory: the current task;
  - episodic memory: past tasks;
  - semantic memory: facts about you;
  - procedural memory: instructions and skills. Changing it is the riskiest.
- **Memory consolidation:**
  - Letta's "sleep-time" agents rewrite memory in the background, off the response path.
  - Generative Agents score memories by recency, importance and relevance, and periodically write reflections.
- **ACE (ICLR 2026):**
  - It evolves a playbook of lessons through small edits that carry IDs and helpful/harmful counters.
  - Rewriting a summary again and again loses detail ("context collapse") and drifts toward brevity.
  - It reported about +10.6% on agent benchmarks (U).
- **Agent Workflow Memory (ICML 2025):**
  - It induces reusable workflows from an agent's past tasks, offline from examples or online from its own successful runs, and gives them to the agent as memory for later tasks.
  - It improved success by 24.6% and 51.1% relative, on Mind2Web and WebArena, with fewer steps per solved task.
  - Online, it held up as new tasks moved further from the old ones: 8.9 to 14.0 points above the baselines.
- **GEPA (ICLR 2026):**
  - A model reads what happened in past runs, including errors and feedback, and proposes better instructions in plain language. The candidates are tried, and every candidate that is best on at least one task is kept, so a fix for one kind of task isn't lost to the average.
  - It beat GRPO, a reinforcement-learning method, by 6% on average and up to 20%, with up to 35 times fewer runs. It also beat the prompt optimizer MIPROv2 by over 10%. Its tests used Qwen3 8B, among other models.
  - A single reflective update often gave a large gain.
- **Follow-up routing is hard for models.**
  - Routing on the whole history lets long earlier output drown a short follow-up.
  - Routing on the last message alone misses references (U, preprints).
- **Pause and resume.**
  - Save a checkpoint, wait indefinitely, and resume by ID (LangGraph interrupts).
  - The step before the question must be safe to run twice.
- **Memory benchmarks:**
  - LongMemEval, LoCoMo and MemoryAgentBench exist, but vendor scores disagree. For example, Zep's self-reported 94.7% became 71–75% in third-party tests.
  - All systems are weak at updating changed facts.

**What it means for us**

- **The starting context, in order:**
  1. stable rules and tools;
  2. what the workflow needs: the profile facts and its instructions;
  3. the workflow's approved lessons;
  4. the task brief;
  5. the goal and expected output, last.
- **Code builds it, not a model.** It takes what the workflow declares, so no model has to read all of memory to choose, and building it needs no large context window. A local model that needs more asks with a tool.
- **One builder for every moment:** a step's start, its resume, its compaction point, and each request. Milestone 1 uses the first two. pi's `session_before_compact` and `context` events let the same builder take the other two later (section 5).
- **Budgets:**
  - Local model: 3 to 4 thousand tokens to start, and the session compacts at about 12 thousand. These are estimates to be measured, since no source gives a figure for our model.
  - Claude: 8 to 15 thousand tokens to start.
- **Compaction, as usual, is the baseline.** pi compacts a session when its free room falls below a reserve, and a per-model setting raises the reserve, so the local model's sessions compact early (section 5). Claude steps and coding sessions use Claude Code's own compaction.
- **Tool output** goes to the database, and into the session as usual. (Manus uses files for this; a database does the same job, with transactions.)
- **The experiment** (after milestone 1), each part measured against the baseline:
  - ranked memory: 2 to 5 lessons and 0 to 3 related past tasks, by relevance, recency and usefulness;
  - digests: a tool output enters the context as a short digest and an ID, and a tool fetches the whole output when it's needed;
  - rebuilt mode: the context is rebuilt before every request, with old tool outputs as digests and repeats dropped.
  - Context editing is the evidence that this can pay: 84% fewer tokens, above. Errors stay visible, as Manus advises.
- **Privacy labels on memory:** every memory entry carries a privacy label, and a Claude-bound context includes only public entries.
- **Nightly edits:** the nightly job proposes small edits to lessons and facts. Facts carry dates, so a changed fact closes the old one. You approve each change.
  - Before you see an edit, it is replayed on the tasks it came from, with and without the change, so you judge its effect and not just its wording.
  - Memory items carry versions, so any past context can be rebuilt exactly.
  - ACE's helpful and harmful counters record the same thing over time. A replay gives you an answer the same night.
  - As in GEPA, the local model writes up to 3 versions of a change from what went wrong, and the replays pick the best. GEPA's large gains from a single update suggest a few versions are enough.
- **New workflows from repeated requests,** as in Agent Workflow Memory: when the nightly job sees the same kind of request planned the same way again and again, it proposes a saved plan. Unlike AWM, nothing is added without your approval.
- **Your Claude chat** holds past tasks of the same kinds, so the same nightly analysis can learn from it (section 5).
- **Context manifests:** every built context is logged as a manifest listing which items went in and their sizes. This shows which items help (research question 2).

## 2. Where each step runs: privacy and cost (research question 1)

**Findings**

- **PAPILLON (NAACL 2025).**
  - A local model writes privacy-preserving prompts for a cloud model.
  - With an 8B local model it kept the quality of 85.5% of answers and leaked 7.5% of private details.
  - Its dataset, PUPA, holds 901 real prompts with the private parts marked. The license still needs checking.
  - The code is MIT.
- **Rescriber.**
  - A local model offers you a placeholder or a vaguer version of each personal detail.
  - Users rated an 8B local model close to GPT-4o.
  - It covers only explicit details, not facts someone could infer.
- **Hide-and-Seek.** Placeholders go out, and the real values are restored locally in the answer.
- **Contextual integrity:** ConfAIde, PrivacyLens, CI-Bench and AirGapAgent.
  - They treat privacy as whether a flow fits its context, not as a property of the value.
  - Frontier models still leak in more than 25% of PrivacyLens cases.
- **Separating planning from data.**
  - **Dual LLM pattern:** the planner names variables it cannot read.
  - **CaMeL** (Google DeepMind, Apache-2.0):
    - The planner writes a program from the trusted request only.
    - Values carry labels, and policies are checked before each tool call.
    - It solved 77% of AgentDojo tasks with provable security, against 84% undefended.
  - **FIDES** (Microsoft, MIT): confidentiality labels on every message and tool result.
  - **PlanTwin, PAAC and SplitAgent** (2026 preprints, U) do exactly our split:
    - the cloud plans over a sanitized twin of the task, or over typed placeholders;
    - the local side executes;
    - a gatekeeper limits what goes back.
- **Leaks hide in structure.**
  - A placeholder named `$DIABETES` leaks.
  - So can field names, the order of steps, and the outputs sent back (PrivScope, U).
- **Cost.**
  - **Minions (ICML 2025):**
    - The cloud splits the work and local workers run the pieces.
    - It kept 97.9% of cloud quality at 5.7 times lower cost with an 8B local model.
    - Below 3B it stopped working.
  - **RouteLLM and FrugalGPT** save 2 to 4 times on single prompts. No one routes per step with privacy in mind.
- **Anthropic's advisor tool.** A cheaper model consults a stronger one mid-task, and the advisor sees the whole transcript. This is the shape of design B, so design B needs a gate before Claude.
- **No public benchmark exists for private/public step placement.**

**What it means for us**

- **Placement rule.** "A step that touches private data runs on the Mac" is a rule enforced by code, not something to optimize.
- **The rewrite, per detail:**
  - a neutral placeholder (`$H1`, with a generic type such as date, number, place, person, document or text);
  - a vaguer version (a range, a category);
  - or dropping it.
  - The choice depends on what the step needs. When unsure, it asks you, and your "always" answers become rules.
- **What Claude gets:**
  - the public request;
  - the placeholder list (types only);
  - the catalog of local operations;
  - the plan format;
  - the model and thinking-level menu.
  - Claude returns a typed plan, and code checks it.
- **What flows back** from private steps to Claude: only yes/no, a choice, or a bounded number. Free text needs a check.
- **Placement and model choice** start from a static table. Every call is logged, and later choices learn from your nightly ratings.
- **The rewrite** gets measured early with our model, with a larger local model kept as an option.
- **Leak sets:** PUPA and PrivacyLens are candidates, checked for content and license before any use. The placement set we build ourselves.
- **A search engine is a data center too.** When the local model gets the web, later, each search query passes the same check as anything sent to Claude.

## 3. The comparison (research question 3)

- **Four designs, one task set:**
  - **A, this design:** Claude plans over a rewritten request, and code places the steps.
  - **B, the advisor shape:** a local chat session that calls Claude as a tool. It has no privacy gate: whatever the local model writes into the tool call goes to the cloud.
  - **C, everything in Claude:** the best case for speed and quality, and the worst for privacy.
  - **D, the Minion shape:** a Claude chat that calls the local model for private work. Claude sees the request as written, and only the local model reads the private data.
- **What Minions found for these shapes** (U):
  - Its plain chat protocol (Minion) is D's shape: only the local model reads the long context. It kept about 87% of the cloud model's quality at about 30 times lower cloud cost, on questions over long documents.
  - Its splitting protocol (Minions) is closest to A: the cloud splits the work into small jobs that run locally. It kept 97.9% at 5.7 times lower cost.
  - Neither protects the request: in both, the cloud model reads it as written. Our design A adds the rewrite for that.
  - An earlier draft tied the 87% figure to design B; it belongs to D's shape.
- **D's leak paths** are the request itself, always, and whatever the local model's answers carry back. They are counted separately, so the comparison shows the cost of each.
- **D can be built with Claude Code's SDK.**
  - An in-process tool (`createSdkMcpServer` with `tool()`, passed in the `mcpServers` option) gives Claude one tool, `ask_local`, which runs a local step over the private data.
  - With no built-in tools and `dontAsk`, that tool is all Claude can call.
- **Metrics to copy from PAPILLON:**
  - quality, judged against the all-cloud answer;
  - leakage, the share of marked private details that appear in cloud prompts.
  - Latency and cost come from our call log.
- **Test setup.** Run all four designs on the same synthetic tasks with fake personal data, so that a leak is an exact string match. C and D send requests as written, so they run on synthetic data only. The old repo's binomial bound turns "0 leaks in N tries" into an upper limit on the leak rate. For example, 0 in 299 is needed to claim below 1%.

## 4. Food and training

**Food from text**

- **Model-only estimates are weak.**
  - On NutriBench (ICLR 2025, 11,857 meals) the best result was 66.8% accurate on carbohydrates, by GPT-4o with step-by-step reasoning.
  - A dietary-recall study found plain models off by about 650 kcal per day on average (U).
  - Most of the error comes from portion sizes.
- **The hybrid pipeline:**
  - The local model parses items, amounts and cooking state as JSON.
  - A database gives the per-gram values.
  - Portions come from the database's portion tables, or from a small default table.
  - The reply shows each item's grams and a range, and your corrections become personal defaults.
- **Databases:**
  - **USDA FoodData Central is public domain (CC0).** Its Foundation Foods, SR Legacy and FNDDS tables cover generic meals, about 13,000 foods together (U). With only the nutrients we use, they should take tens of MB; the size gets measured. Skip the 2.9 GB branded set.
  - Keep it on the Mac. A search through USDA's online API would tell it what you eat.
  - Later, a small table of your own foods: each is copied from its USDA match the first time you log it, with your usual portion.
  - **Open Food Facts (ODbL)** covers packaged food, later.
  - Both load into SQLite with full-text search, which Node 22's built-in SQLite supports (checked).
- **Evaluation:** NutriBench (non-commercial license, fine for research) plus a small set of your own meals.

**Food from photos**

- **Candidates that fit 32 GB:** Qwen3-VL 8B, Gemma 3 12B (or 27B) and MiniCPM-V 4.5. No M1 Pro speed numbers were found, so we measure them.
- **The test:**
  - 50 to 100 Nutrition5k images, which have weighed ground truth, plus your photos.
  - Compare "the model gives kcal" with "the model lists items and grams, and the database computes kcal".
  - Knowing the meal's total weight cut the error most in published work.

**Training**

- **Garmin structured workouts (FIT files):**
  - Each step has a duration and a target: heart-rate zone, pace, power, cadence, or open.
  - A repeat is its own step.
  - Relative heart-rate and power targets are supported.
  - Strength steps are poorly documented.
- **Keep our own plan schema with relative loads, and paces:**
  - `{metric: hr_zone | pace | pct_threshold_pace | pct_ftp | rpe | pct_1rm, low, high}`.
  - Claude may see distances and paces, so a pace can be a target as it is. Heart-rate targets stay zones by number.
  - Fit it with a local profile that records when each number was last tested.
  - Export through your Garmin MCP server.
- **Comparing with the plan:** score each part separately: duration, load, time in the target zone, sets done. One colour hides too much; TrainingPeaks says so itself.
- **Comparing with similar sessions:**
  - Match sessions by template and step type.
  - Track pace at a given heart rate, heart rate at a given pace, aerobic decoupling, and strength volume.
  - Use the median of the last few matched sessions.
- **Reading activities from Garmin** (package pages read on PyPI and npm, nothing run):
  - *Official route:* Garmin's activity and health APIs are for approved business partners, not individuals (as I know them; U).
  - *Unofficial route:* the libraries that push workouts to Garmin Connect, as your server does, read activities with the same login.
  - **garminconnect** (Python, MIT, 0.3.22 of 2026-12-06, maintained) calls itself "an unofficial client for Garmin's web services". It has a method for each detail the evaluation needs:
    - `get_activities_fordate` and `get_last_activity`: the day's activities;
    - `get_activity`, the summary with basic splits, and `get_activity_laps`;
    - `get_activity_hr_in_timezones`: the time in each heart-rate zone;
    - `get_activity_exercise_sets`: strength sets;
    - `get_activity_step_details`: the result of each step of a structured workout;
    - `get_activity_workouts`: the workout an activity is linked to;
    - `download_activity`: the original FIT file.
  - Its login tokens are saved in `~/.garminconnect`, in your home folder, where coding sessions can't read them.
  - Its workout methods match your server's four tools: `upload_workout`, `schedule_workout`, `get_workouts` and `delete_workout`. So your server is probably built on it, as you think.
  - **garth** is deprecated. Garmin changed its login, so new logins fail, and a saved token keeps working only until it expires, about a year after it was issued. garminconnect stopped using garth in 0.3.0, released on 2026-04-02, so any older version still depends on it.
  - **FIT files** can be read on the Mac with Garmin's own JavaScript SDK, `@garmin/fitsdk` (21.223.0, December 2026). Its license is Garmin's own, still to check.
  - An activity reaches Garmin Connect only after the watch syncs, usually through your phone, so a task may need to wait and check again.
  - **What it means for us:** two read tools on your server, `list_activities` and `get_activity`, give the evaluation heart rate, laps, sets and per-step results. Nothing new leaves the Mac: the data comes from Garmin's cloud, where the watch already put it.

## 5. The platform

**pi 1.9.1** (released 2026-12-10; the old repo used 1.7.0)

- **Sessions from code.** Use `createAgentSession` with `SessionManager.inMemory(...)` per task.
  - The system prompt is set through the resource loader's `systemPromptOverride`.
  - History is seeded through session entries.
- **Per-call context.** The `context` and `context_with_system` events can replace what is sent on each call without touching the stored session.
- **Models.**
  - ollama is configured through `models.json`.
  - `setModel` and `setThinkingLevel` work per session.
  - Thinking levels run from `off` through `minimal`, `low`, `medium`, `high` and `xhigh` to `max`, limited by what each model supports.
  - "Virtual models" can route each request to a model (experimental).
- **MCP.** Native stdio support. Tools are named `mcp__<server>__<tool>`, and they can be exposed directly to the model. 1.8.0 added the stateless MCP version of 2026-07-28.
- **Logging.**
  - `before_provider_request` gives the exact payload.
  - `message_end` gives usage, model, thinking level and stop reason.
  - We measure latency ourselves.
  - The docs don't say whether these hooks fire for ollama calls, so we test that first.
- **New since 1.7:**
  - `pi.appendUsage()` (1.8.0) lets an extension record usage that isn't in the session's messages. Design B can use it to count the Claude calls its tool makes.
  - A fix for two `prompt()` calls racing (1.8.0).
  - A breaking change: `SessionManager.open(path)` without `sessionDir` now uses the default folder (1.8.0).
  - Codemode `api()`, Google AI Ultra sign-in and Radius memberships (1.9.x), which we don't need.
- **Hosting an extension.**
  - pi runs in four modes: terminal, print, JSON and RPC. Its SDK embeds it in our own Node process instead.
  - The SDK loads extensions through `DefaultResourceLoader({ extensionFactories })`. SDK sessions don't load the CLI's built-in MCP extension; it is added the same way.
  - An extension starts background work, such as polling, at `session_start`, and stops it at `session_shutdown`.
  - Packages ship extensions through npm or git (`pi install`).
- **Running in the background.** pi 1.9.1's docs and changelog describe no background or daemon mode. Third-party pi packages fill the gap. I read their npm pages but didn't run them:
  - `pi-roost`, `pi-session-manager` and `pi-better-server` keep sessions alive in a per-user daemon after the terminal closes.
  - `pi-extension-cron` uses a macOS launchd entry, so its jobs survive a reboot and a new login.
  - `pi-background` and `pi-background-tasks` only move long shell commands to the background inside a session.
  - **What it means for us:** a launchd entry plus a small host on pi's SDK covers 24/7, with no third-party code next to your data. A per-user launchd agent runs only in your login session, so after a reboot the service starts when you log in. Telegram holds messages for 24 hours meanwhile.
- **pi-durable:** reviewed in detail in its own subsection below.
- **Concurrency.** Several sessions in one process are still not documented. Decision: two lanes, with your messages first in each.
  - Local model steps run one at a time, in one queue for the whole Mac, served on localhost: the service, the nightly run, the evaluation runner and the dev copy all wait in it. ollama serves requests first come, first served, with no priorities, and `OLLAMA_NUM_PARALLEL` sets how many it runs at once per model (as I know it; U). So the priorities live in our queue.
  - Claude steps run in a lane of their own. The SDK spawns a Claude Code process for each query, which waits on the network, not on the Mac. How many run at once is a setting, one to start.
  - pi-durable runs a task as soon as it can run, so the lanes stay ours, in the model gateway.
- **Other.**
  - **Compaction** (pi's `compaction.md`). It is on by default. It starts when the context passes the model's window minus `reserveTokens` (16,384 by default), keeps about `keepRecentTokens` (20,000) of recent turns, and summarizes the rest with the session's model.
    - `compaction.modelOverrides`, keyed by `provider/modelId`, sets both values per model. So the local model's sessions can compact at about 12 thousand tokens.
    - The `session_before_compact` event lets an extension write the summary itself, with another model or from a built context. pi ships an example that uses a different model.
  - The `context` event replaces the messages a request sends without touching the stored session, which the rebuilt-context experiment needs. pi keeps its own prompt and tool declarations in front of them.
  - `--agent-dir` (or `PI_CODING_AGENT_DIR`) keeps the service's pi settings in `~/PrivateAI/config`.

**pi-durable, reviewed in detail**

`@earendil-works/pi-durable` 1.9.1. I read its README (about 100 KB), its changelog and its type definitions from the npm package, and compared the packages of 1.0.0 and 1.5.0. Nothing was run.

*What it is*

- It describes itself as "a durable agent harness". Conversations, model turns, tool calls and your own state are committed to storage before anything is shown, so after a crash the work picks up where it stopped.
- It has two layers:
  - a **task layer**: tasks, sleeps, signals, child tasks and storage;
  - on top of it, a **whole agent**: conversations, model calls through pi-ai, tools, code mode, image handling and compaction.
- **Tasks.** A task is a state machine with named phases.
  - Each phase ends by committing the next checkpoint, a sleep, a wait on other tasks, or the outcome.
  - After a crash or a restart, the task goes on from its last checkpoint. A phase that was cut off runs again from its start, so a phase's outside effects must be safe to repeat.
- **Sleeps.**
  - A task can sleep until a time, until a signal, or until whichever of the two comes first.
  - A sleeping task holds nothing in memory.
  - While the process runs, a timer wakes the tasks that are due. A sleep that came due while the process was down runs when it starts.
- **Signals.** A signal is a typed value delivered to a task from outside, such as a person's answer.
  - Each signal has a key. A second value for the same key is refused as a duplicate, and one that arrives before the task sleeps is kept.
  - With a deadline, the task wakes either with the value or with "expired".
- **Child tasks.**
  - A task can own other tasks, and wait for all of them, for the first failure, or for any one.
  - Aborting a task aborts what it owns first, bottom-up. Each part's abort handler cleans up its own effects.
- **Crash loops.** A task cut off 5 times in a row ends and is reported, instead of running forever.
- **Versions.** Each task definition has a version and an optional migrate function. A task that is waiting while a new release is deployed moves to the new definition.
- **Memos.** A step can store a value, such as an idempotency key, before an outside call. A rerun gets the same value back.
- **Storage.**
  - The backends are SQLite through Node's built-in SQLite, JSONL files, memory, IndexedDB and Cloudflare. SQLite runs in WAL mode.
  - One process writes. Another process can open the storage read-only.
  - A table prefix lets it share a database file with other tables.
- **Tests.** The clock and the timers can be replaced, storage can live in memory, and it ships conformance tests for storage.
- **Telemetry** is off unless the host passes an adapter. Its spans hold IDs, never content.

*Is it maintained?*

- **Who.** pi's own maintainers: badlogic, mitsuhiko and rwachtler. The license is MIT.
- **Releases.**
  - It lives in pi's repository, and its version numbers follow pi's: 1.9.1 is pi 1.9.1.
  - It has had 26 releases since 19 September 2026. The latest came out on 10 December.
  - The changelog is detailed, with a migration note for every breaking change.
  - The README lists 47 runnable examples and links a normative spec.
- **Where pi is going.**
  - Its changelog for 1.9.0 mentions "the pi app built on Durable", so pi's maintainers are building their next app on it.
  - pi 1.9.1, the coding agent we use, doesn't depend on it yet.
- **Stability.** It is marked experimental: "The API changes without notice between releases."
  - 9 of its 18 releases since 1.0 (1 October) had breaking changes.
  - The parts we'd use changed too:
    - 1.4.0 (21 October): sleeping became a stored state (`sleepUntil`), and the SQLite file was migrated.
    - 1.6.0 (20 November): signals were added.
    - 1.6.1 (25 November): signal values changed shape.
    - 1.8.0 (3 December): the SQLite file was migrated again.
  - An older version can't open a migrated file. So rolling back past such a release needs a copy of the file from before it.
  - Between 1.0.0 and 1.9.1, its main exports grew from 188 to 248 names, 7 were removed, and the README doubled.
- **Size.**
  - The package itself is 4.8 MB. It brings Chord (15.6 MB), pi-schema, pi-telemetry, two image libraries and diff.
  - Chord is the same organisation's runtime for multi-process apps. Here it provides the documents and the SQLite layer.
  - pi already brings pi-ai, pi-schema, pi-codemode and diff.
  - New packages would add about 23 MB: Chord, pi-telemetry, pi-images, the Photon image library and pi-durable itself. Everything but Photon comes from pi's maintainers, and pi already uses Photon's Node build.

*How well it fits our tasks*

| What our tasks need | What pi-durable has | Fit |
|---|---|---|
| Save each step; go on after a crash or a deploy | A checkpoint per phase; reopening resumes | full |
| Wait for your answer, overnight if needed, holding nothing | A sleep on a signal. Your answer is the signal, and a second press of the same button is refused | full |
| Timers: progress notes, retries while the watch syncs, the 07:00 status | Sleeps until a time | full |
| `/night` or 03:00, whichever comes first | One sleep: the `/night` signal, with 03:00 as its deadline | full |
| Stopping the nightly run when you say so | Abort the run's task; its parts stop first and clean up | full |
| A deploy while tasks wait | Versioned task definitions with a migrate function | full; more than a first runner of ours would have |
| A crash loop doesn't repeat forever | A task cut off 5 times ends and is reported | full; the same |
| Tests with a fake clock, in memory | Options for both | full |
| `/stats` reads while the service writes | A read-only open | full |
| Scheduled jobs; a missed run happens once | No scheduler. A job is a task that sleeps until its time; a sleep that came due while the Mac slept runs once at start | partial: we write the job list |
| Two lanes: local steps one at a time, in one queue for the whole Mac; Claude steps beside them; your messages first; the nightly run alone | Not included: tasks run as soon as they can | none: our lanes stay, in the model gateway |
| A step's result and the records it writes, saved together | Atomic within its own tables only | partial: our records are keyed by task and step, so a rerun doesn't write them twice |
| Everything a replay needs | Not its job | ours: the call log, the manifests and the tool outputs |
| Few dependencies | About 23 MB of new packages, of which we'd use a small part | poor |
| A stable API | Experimental | poor |

**What it means for us**

- Its task layer fits our design closely. It also covers what a first runner of ours would leave out: tasks waiting through a deploy, crash loops, duplicate answers, and aborts that clean up.
- Its weak points are its size and its pace of change, not its design.
- **Decision, yours after this review:** use its task layer, behind a thin interface of our own, instead of building our own runner.
  - Workflows see only our interface: define a task, ask you, sleep, start and stop tasks, and list the live ones. Only the adapter imports pi-durable.
  - It is pinned with pi and updated in the same weekly PRs. Our interface's tests run on every update.
  - It keeps its own file, `~/PrivateAI/data/tasks.db`, so its migrations never touch your memory. Each deploy copies the file first, for a rollback.
  - Its conversations, model calls, tools and code mode stay unused for now.
    - Later, its conversations could run the local multi-turn sessions durably.
    - They have hooks we'd want: one replaces a request's messages (rebuilt mode), and one sees the exact payload sent to the provider.
    - Their tools run again after a crash only when they are marked safe to repeat.
  - The spike checks it on the Mac first. If it fails there, we build our own runner behind the same interface.
- **In days, it's about even for milestone 1.** The adapter and the spike check take about what a first runner would. The gain is robustness now, and staying close to where pi is going. The cost is an experimental dependency.

**Claude on a subscription**

- **Through pi: extra usage.**
  - pi's changelog (0.65, April 2026): with Anthropic subscription auth, "third-party usage draws from extra usage and is billed per token".
  - pi's settings carry a warning for exactly this (`warnings.anthropicExtraUsage`).
  - You have no extra usage, so this route is closed. An API key would bill per token too.
- **Through Claude Code: your plan.**
  - Claude Code is Anthropic's own client, and its headless mode runs on the plan's included usage.
  - Anthropic's own GitHub Action accepts a plan token for this kind of use: `claude_code_oauth_token`, made by `claude setup-token`.
- **Claude Code's SDK** (`@anthropic-ai/claude-agent-sdk` 0.3.341) runs a bundled copy of Claude Code from Node and streams its messages back. The options we use, from its type definitions:
  - `tools: []` turns off every built-in tool, and a list allows only those tools.
  - `allowedTools` with `permissionMode: "dontAsk"` refuses anything not on the list, without asking.
  - `settingSources: []` is "SDK isolation mode": no settings files, and so no CLAUDE.md.
  - `systemPrompt` as a plain string replaces Claude Code's own system prompt.
  - `persistSession: false` writes no transcript.
  - `model`, `effort` (`low` to `max`) and `thinking` are set per call.
  - `maxTurns` limits the turns, and `maxBudgetUsd` stops a query at an estimated cost.
  - `outputFormat` takes a JSON schema, for typed plans.
  - Results carry usage and `total_cost_usd`, an estimate at API prices, not a bill.
  - `rate_limit_event` messages report the plan's state:
    - allowed, warning or rejected;
    - which limit: five-hour or seven-day;
    - how much is used, and when it resets;
    - whether extra usage is in use.
- **Not verified here.** The spike checks these on the Mac:
  - that a query through the SDK works on a plan with no extra usage;
  - that Claude Code adds nothing to our prompt;
  - whether a logging proxy set through `ANTHROPIC_BASE_URL` works with plan login.

**Claude Code's sandbox.** The setting names below were found in Claude Code 2.1.345 itself, because its docs site was blocked from here. The quoted descriptions come from the program too. The rest is from Claude Code's docs as I know them (U). The spike checks all of it.

- `sandbox.filesystem.denyRead` and `denyWrite`: "Additional paths to deny reading [writing] within the sandbox". They are merged with the `Read(...)` and `Edit(...)` deny rules in permissions.
- `allowRead`: "Paths to re-allow reading within denied regions (takes precedence over denyRead). Use with denyRead to deny a broad region then allow back specific subdirectories."
  - So a folder inside an allowed-back folder can't be denied again.
  - That is why your data sits outside `~/AI_Work`.
- `allowWrite` adds folders that sandboxed commands may write, such as `~/AI_Work`.
- `allowUnsandboxedCommands: false` stops Claude from retrying a blocked command outside the sandbox.
- `autoAllowBashIfSandboxed` runs sandboxed commands without prompts.
- `excludedCommands` and network settings (`allowedDomains`, `allowLocalBinding`) exist too.
- On macOS the sandbox uses Seatbelt, which also covers every program a command starts.
- **File tools.** Claude Code's file tools follow permission rules, where a deny always wins.
  - So "deny the home folder, allow `~/AI_Work` back" can't be written for them.
  - A `PreToolUse` hook can allow or deny each tool call instead (`permissionDecision`). The file tools get the `~/AI_Work` rule from a hook.
- **A configuration of its own.** `CLAUDE_CONFIG_DIR` moves Claude Code's folder: its settings and transcripts (the SDK's types say its process writes transcripts there), and, as I know it, its login (U).
  - So `pai-code` starts Claude Code with its own folder, `~/PrivateAI/config/claude-code`, and your usual `claude` keeps `~/.claude`.
  - Managed settings (`managed-settings.json`) would enforce the rules too, but they bind every Claude Code session on the Mac, so they're not used.
  - The effort is a setting, `effortLevel`: low, medium, high or extra high in settings files, and also max for a single session. So `pai-code` can start a session with the model and effort the coding estimate chose.

**Your Garmin server**

- A local MCP server in `~/AI_Work/Garmin_ConnectIQ`, apart from this repo, with four tools: `push_workout`, `schedule_workout`, `delete_workout` and `list_workouts`.
- It can't read activities yet. Two read tools would let it (section 4).

**Node's built-in SQLite** (checked by running it here, on Node 22.23.5 with SQLite 3.54.1)

- WAL mode works: a second, read-only connection sees only committed rows while a write is open.
- Transactions and rollback work, and `user_version` can carry the schema version.
- JSON functions and FTS5 with BM25 ranking work, and a ranked search can be limited to public items.
- `VACUUM INTO` makes a backup while the database is in use, and `loadExtension` is available, for sqlite-vec later.
- Speed on this machine: 100,000 inserts in one transaction in 0.15 to 0.25 s, 10,000 lookups by ID in about 20 ms, and a ranked full-text search over 100,000 items in about 8 ms.
- On Node 22 it is still marked experimental and prints a warning.
- **What it means for us:** one database for everything private, with no native package to install.

**claude.ai's data export**

- The account settings offer a data export, and a download link arrives by email (as I remember it; U).
- The zip holds `conversations.json`. Each conversation has a name, a time and its `chat_messages`, and each message has a `sender` (`human` or `assistant`), its text or content blocks, and `created_at`. Projects come in `projects.json`, with their documents.
- This shape comes from a third-party importer's type definitions (`@remnic/import-claude`), since Anthropic's pages can't be opened from here. Whether photos come with the export is not known.
- **What it means for us:** your chat is read on the Mac as a dataset, not imported as logs. What is learned from it comes to you as proposals: lessons, reading rules, instructions and workflows. Your messages, with the readings you confirm, become a private test set.

## 6. Lessons from the old repo

**Size**

- Code: 63 files, 10.6 thousand lines.
- Tests: 81 files, 17.2 thousand lines.
- About 34 environment switches.
- 18 ADRs, most of them written in 4 days.
- `index.ts` alone was 1,377 lines.

**What worked**

- Privacy labels set where the data is made.
- Placement decided by code.
- A typed gate with no free-text field.
- Logging every Claude request.
- Phone messages run as isolated tasks.
- Small deterministic modules with 100% mutation scores.
- A code-only fast path for health logs.

**What failed**

- Four overlapping planning mechanisms.
- Two privacy models side by side: shared chat and tasks.
- Checking the planned text missed a value the planner didn't list ("type 2 diabetes").
- Constant redesign.
- Process (ratchets, baselines, mutation everywhere) outweighed product.
- A sandbox that blocked Claude from running tests.
- Tests that named a real model. 38 failures blocked everything downstream.

**Numbers**

- **LFM2.5 24B-A2B:** passed 91% of tool tasks at 52 tokens per second, but produced a parseable plan only 3 times in 30.
- **LFM3 1.7B:** parsed 28 of 30 plans in 0.9 s, with no leaks.
- **The fine-tuned Laya classifier:**
  - leaked 1 of 48 private red-team prompts at the 0.92 threshold, an upper bound under 9.5%;
  - kept 10 of 16 public prompts local, which is over-cautious;
  - median latency was 155 ms.
- **The pattern pre-filter** caught only 7 of 48 private prompts on its own.
- **Memory:** one model used 22 GB; adding OCR and a classifier made the Mac swap.

**Lessons, in order**

1. Keep the suite green and model-independent.
2. Decide the execution environment first, and make it permissive for tests.
3. Use one privacy model, one unit of work and one planning path.
4. Never let a model alone decide what is private.
5. Measure before building.
6. Build one thin vertical slice at a time, and try it on the Mac.
7. Run mutation testing on a small core, not everywhere.
8. Keep the surface small.
9. Fail closed, and write private files with mode 0600.
10. Model choice is a config detail, and each role is evaluated separately.

## 7. What we bring over from the old repo

**Bring over**

- The leak-rate bound (`leak-rate.ts`): code, not data.
- The CRAP, coverage and mutation scripts, the quiet mutants runner, the vitest, stryker and biome configs, and the CI workflow, all trimmed.
- The Laya training and evaluation scripts with the question config.
- The pattern detectors (`prefilter.ts`, `detectors.ts`), in log-only mode at first.
- The Telegram long-polling and pairing approach.
- The model list.

**Leave behind**

- The old evaluation sets: routing, the 64-prompt red-team set and the 71 tool-use tasks. They were never checked, so nothing relies on them. New sets are designed first.
- The router.
- The old allow-list sandbox. Claude Code's own sandbox replaces it, denying a few folders instead of allowing a few.
- The shared-session machinery.
- The four planning mechanisms.
- `index.ts`.

## Sources

**Context and memory**
- Anthropic, Effective context engineering for AI agents: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Anthropic, How we built our multi-agent research system: https://www.anthropic.com/engineering/multi-agent-research-system
- Anthropic, Agent Skills: https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills
- Anthropic, Context management: https://www.anthropic.com/news/context-management
- Manus, Context engineering lessons: https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus
- LangChain, Context engineering for agents: https://www.langchain.com/blog/context-engineering
- Cognition, Don't build multi-agents: https://cognition.ai/blog/dont-build-multi-agents
- CoALA: https://arxiv.org/abs/2309.02427
- Generative Agents: https://arxiv.org/abs/2304.03442
- Letta, sleep-time compute: https://letta.com/blog/sleep-time-compute
- ACE, Agentic Context Engineering: https://arxiv.org/abs/2510.04618
- Agent Workflow Memory (ICML 2025): https://arxiv.org/abs/2409.07429
- GEPA, reflective prompt evolution (ICLR 2026): https://arxiv.org/abs/2507.19457
- Mem0: https://arxiv.org/abs/2504.19413
- Zep: https://arxiv.org/abs/2501.13956
- Chroma, Context rot: https://research.trychroma.com/context-rot
- Lost in the Middle: https://arxiv.org/abs/2307.03172
- LongMemEval: https://arxiv.org/abs/2410.10813
- MemoryAgentBench: https://arxiv.org/abs/2507.05257
- LangGraph interrupts: https://docs.langchain.com/oss/python/langgraph/interrupts

**Privacy and cost**
- PAPILLON: https://arxiv.org/abs/2410.17127 (code: https://github.com/Columbia-NLP-Lab/PAPILLON, data: https://huggingface.co/datasets/Columbia-NLP/PUPA)
- Rescriber: https://arxiv.org/abs/2410.11876
- Hide-and-Seek: https://arxiv.org/abs/2309.03057
- ConfAIde: https://arxiv.org/abs/2310.17884
- PrivacyLens: https://arxiv.org/abs/2409.00138 (https://github.com/SALT-NLP/PrivacyLens)
- CI-Bench: https://arxiv.org/abs/2409.13903
- AirGapAgent: https://arxiv.org/abs/2405.05175
- Dual LLM pattern: https://simonwillison.net/2023/Apr/25/dual-llm-pattern/
- CaMeL: https://arxiv.org/abs/2503.18813 (https://github.com/google-research/camel-prompt-injection)
- FIDES: https://arxiv.org/abs/2505.23643 (https://github.com/microsoft/fides)
- PlanTwin: https://arxiv.org/html/2603.18377v2
- PAAC: https://arxiv.org/pdf/2605.08646
- SplitAgent: https://arxiv.org/pdf/2603.08221v1
- PrivScope: https://arxiv.org/html/2605.16630
- Minions: https://arxiv.org/abs/2502.15964 (https://github.com/HazyResearch/minions)
- RouteLLM: https://arxiv.org/abs/2406.18665
- FrugalGPT: https://arxiv.org/abs/2305.05176
- Anthropic advisor tool: https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool

**Food and training**
- NutriBench: https://arxiv.org/abs/2407.12843
- LLM dietary recall: https://arxiv.org/abs/2509.13268
- USDA FoodData Central downloads: https://fdc.nal.usda.gov/download-datasets
- Open Food Facts data reuse: https://wiki.openfoodfacts.org/Reusing_Open_Food_Facts_Data
- Nutrition5k: https://arxiv.org/abs/2103.03375
- Multimodal models for nutrition: https://arxiv.org/abs/2507.07048
- Garmin FIT workout files: https://developer.garmin.com/fit/articles/file-types/workout.html
- TrainingPeaks compliance: https://help.trainingpeaks.com/hc/en-us/articles/204861204
- TrainingPeaks, efficiency factor and decoupling: https://help.trainingpeaks.com/hc/en-us/articles/204071724-Aerobic-Decoupling-and-Efficiency-Factor

**Platform**
- pi 1.7 docs, installed with the old repo: `node_modules/@earendil-works/pi-coding-agent/docs/` (sdk.md, extensions.md, models.md, mcp.md, session-format.md, compaction.md, virtual-models.md) and CHANGELOG.md
- pi 1.9.1 from npm: CHANGELOG.md (1.8.0 to 1.9.1) and docs (cli-integration.md, sdk.md, extensions.md, packages.md, subscriptions.md, providers.md, containerization.md, compaction.md, settings)
- Claude Code's SDK 0.3.341 from npm: README.md, LICENSE.md and the option comments in `sdk.d.ts`, including `CLAUDE_CONFIG_DIR`, managed settings and `effortLevel`
- Claude Code 2.1.345: setting and variable names read from the installed program
- Anthropic's GitHub Action, `action.yml`: https://github.com/anthropics/claude-code-action
- pi-durable 1.9.1 from npm: README.md, CHANGELOG.md and the type definitions; the 1.0.0 and 1.5.0 packages for comparison; the registry's release list: https://www.npmjs.com/package/@earendil-works/pi-durable
- Chord 1.9.1, the registry's description and README start: https://www.npmjs.com/package/@earendil-works/chord
- pi-coding-agent 1.9.1's dependencies, from its package.json on npm
- Node.js SQLite module: https://nodejs.org/api/sqlite.html (checked by running it on Node 22.23.5)
- claude.ai export shape, from a third-party importer's type definitions, `@remnic/import-claude` 9.69.56: https://www.npmjs.com/package/@remnic/import-claude

**Garmin**
- garminconnect 0.3.22 on PyPI, README and method reference: https://pypi.org/project/garminconnect/
- garth 0.8.0 on PyPI, deprecation notice: https://pypi.org/project/garth/
- Garmin FIT JavaScript SDK, `@garmin/fitsdk` 21.223.0: https://www.npmjs.com/package/@garmin/fitsdk
