# private-ai: architecture (v8, approved 2026-12-12)

Read this with `brief.md` (what and why) and `research.md` (the evidence).

Approved on 2026-12-12, after seven drafts. From here on it changes through git, and each decision is recorded as an ADR (section 19).

**The short version**

- **The unit of work.** Every request becomes a task.
- **One planning path.** Every task runs a typed plan. A workflow brings a fixed plan written in code; any other request gets its plan from Claude.
- **Where steps run.** Code checks where each step runs, and a step that touches private data always runs on the Mac.
- **Context.** Code builds each task's context, with one builder made for every moment of a task. In milestone 1 it builds a step's start and its resume, and inside the task the session compacts as usual. Using the builder inside the task too is an experiment, measured against that.
- **Memory.** Everything private stays on the Mac, in SQLite: one database for your data and memory, and one file where pi-durable keeps the tasks.
- **Logging.** Every model call is logged, with enough to replay it.
- **Separation.** One macOS account, two folders. Coding on private-ai runs in a Claude Code configuration of its own, only inside `~/AI_Work`. Your data sits next to it, in `~/PrivateAI`, which no coding session can read.
- **Claude.** Claude runs through Claude Code, on your plan. When it isn't available, the local model does everything.
- **Packaging.** One pi extension, kept running by launchd. Inside it, pi-durable runs the tasks and a scheduler starts the jobs.

## 1. Principles

1. **One unit of work, one planning path.**
   - The unit is the task.
   - Workflows (weight, food, training, plans) are fixed plans in code. Other requests get a plan from Claude.
   - The same runner and the same log serve both.
   - This replaces the old repo's four overlapping planning mechanisms.
2. **Code decides where a step runs; a model may only suggest.** A step with any private input runs on the Mac, always.
3. **Deterministic first, then checked.** Sums, trends, plan fitting and the checks on every action are code. Models read messages, explain, rewrite and plan: the local model reads what a message means with the conversation in view, and code checks what it proposes before anything is stored (ADR 35).
4. **Fail closed at the Claude boundary.** Only content labelled public can reach Claude. Everything sent is logged.
5. **Claude is optional.** Every flow also runs on the local model alone. That is how the service keeps answering when your plan's limits are reached.
6. **Claude steps never get tools that touch the Mac.** They get no tools at all, or web search and fetch only. Coding sessions are the exception: they work inside `~/AI_Work` only (section 2).
7. **Model names live in config.** Tests use a fake model, and the suite stays green.
8. **Small surface.**
   - Few commands and one config file.
   - No file over a few hundred lines.
   - One vertical slice at a time, tried on the Mac before the next.
9. **Measure from day one.** Every model call and every built context is logged, with enough to replay it. You rate how tasks were split.

## 2. One account, two folders

```
 phone (Telegram) ──────────────┐
                                ▼
 ┌─ the service (launchd, your account, its own macOS sandbox) ─────┐
 │ pi hosting the private-ai extension                              │
 │ Telegram intake → tasks → runner → replies                       │
 │ local models (ollama) · Claude through Claude Code · Garmin MCP  │
 │ runs the live copy, in ~/AI_Work/private-ai-live                 │
 │ keeps your data in ~/PrivateAI                                   │
 │ in ~/AI_Work, writes only to the outbox                          │
 └──────────────────────────────────────────────────────────────────┘
      ▲ new releases                        │ status, approved coding tasks
      │                                     ▼ (the outbox)
 ┌─ Claude Code for private-ai (its own configuration, sandboxed) ──┐
 │ reads and writes only inside ~/AI_Work                           │
 │ the repo; tests, CRAP and mutation; the dev copy                 │
 │ deploys, rolls back and pauses the service                       │
 │ can't read anything in ~/PrivateAI                               │
 └──────────────────────────────────────────────────────────────────┘
```

**Two folders.** `~/AI_Work` holds everything coding may touch. `~/PrivateAI` sits next to it, not inside it, and holds only your private things, which no coding session can read.

| Folder | What's in it | The service | Claude Code for private-ai |
|---|---|---|---|
| `~/AI_Work/private-ai` | the repo | reads the coding feedback file | read, write |
| `~/AI_Work/private-ai-live/releases` | the built copies, one per deploy; `current` points at the live one | runs `current` | read, write: deploy, roll back |
| `~/AI_Work/private-ai-live/outbox` | status, and the coding tasks you approved | writes, through the gateway check | read |
| the rest of `~/AI_Work` | your other projects | not used | read, write |
| `~/PrivateAI/data` | the database, the task file, their backups, the app log, photos, and an inbox for your files | read, write | no access |
| `~/PrivateAI/config` | secrets, the service's settings, and Claude Code's configuration for private-ai | read | no access |
| the rest of your home folder | | not used | no access, except a few tool folders such as `~/.npm` |
| system folders, such as `/usr` and `/Applications` | | not used | read |

**Why two folders**

- Claude Code's sandbox works by denying your whole home folder, then allowing `~/AI_Work` back.
- An allowed-back folder beats a denied one, so a coding session can read everything inside `~/AI_Work`.
- So your data can't sit inside `~/AI_Work`. It sits next to it, in `~/PrivateAI`, which stays denied.
- What the service shows coding sessions, its status and the coding tasks you approved, goes to the outbox inside `~/AI_Work`, through the gateway's check (section 7). The outbox is the only place there the service can write.

**Why a live copy, not the repo**

- The service never runs the repo itself. A half-finished change, or a branch you switch to, would reach your assistant at its next restart.
- `npm run deploy` builds the repo and copies the build into `private-ai-live/releases/<version>/`, a copy that doesn't change while you keep coding. The service runs the one `current` points at.
- So a rollback is one switch back to the previous copy, whatever state the repo is in.

**Claude Code for private-ai, with its own configuration**

- Coding on private-ai runs in a Claude Code configuration of its own, in `~/PrivateAI/config/claude-code`. A shell command, `pai-code`, starts Claude Code with it (`CLAUDE_CONFIG_DIR`).
- It holds the sandbox rules and the hook below, the coding commands, the coding model table (section 12), your login and the transcripts.
- Your usual `claude` keeps its own settings in `~/.claude`, unchanged, so these rules don't touch your other work.
- A coding session can't change its own configuration, since it sits outside `~/AI_Work`.
- **One rule for your usual settings, which setup offers:** a deny for `~/PrivateAI`, so a session started the usual way can't open your data with its file tools either. It changes nothing else there. Its shell commands are covered only if you turn its sandbox on.

**How the rules hold,** for sessions started with `pai-code`:

- **Shell commands.** Claude Code's sandbox runs every shell command Claude starts, and every program those commands start, inside macOS's sandbox.
  - Reads: your home folder is denied. `~/AI_Work` and the tool folders are allowed back.
  - Writes: only inside `~/AI_Work`.
- **File tools.** A small hook checks every Read, Edit, Write, Grep and Glob call. It allows only paths inside `~/AI_Work`, so a new folder in your home is covered without a new rule. A deny rule for `~/PrivateAI` backs it up.
- **No way around it.** Claude can't retry a blocked command outside the sandbox (`allowUnsandboxedCommands: false`).
- **No prompts.** Commands inside the sandbox run without asking you.
- **MCP servers.** Servers that hold personal data, such as your Garmin server, are set up for the service only. A deny rule blocks them in this configuration, in case one is added later.
- **The report page.** The service shows your nightly report on a page on localhost. Coding sessions can reach localhost, since the dev copy uses the local queue there, so the page is on a port they can't reach, while the local queue's port stays open to them. The sandbox has to tell the two apart (U, checked on the Mac). The page has no key (section 14).
- **The service's own sandbox.**
  - launchd starts the service under a macOS sandbox profile that denies writes into `~/AI_Work`, except the outbox.
  - So deployed code can't leave your data where a coding session could read it, for example in a debug file.
  - The profile also stops the service from changing the profile or its launchd entry.

**What this gives.** There are only two ways from your data to Claude: Claude steps, and the outbox. The gateway checks both. The report page, the one other way out of the service, is on a port that coding sessions can't reach (U). The operating system closes every other way.

**Deploying and control.** These are commands Claude Code can run, and so can you:

- `npm run deploy` runs the checks, builds, copies the build into `releases/<version>/`, and points `current` at it.
- The service sees the new release, finishes its current step, and restarts on it. A task resumes from its record.
- `npm run rollback` points `current` back at the previous release.
- `npm run pause` and `npm run resume` stop and restart intake. Messages wait in Telegram meanwhile.
- `npm run status` reads `status.json` in the outbox. It shows the live version, uptime, the lanes, recent errors as codes (never message text), and the mode:
  - *Claude,* the normal mode: Claude steps run on Claude;
  - *local:* a limit is reached or Claude can't be reached, so every step runs on the Mac. It shows why, and when Claude is expected back (section 8).
- `npm run report`, run in your own terminal, opens the nightly report on the Mac (section 14). In a coding session it can't reach the page's port, so it fails (U).
- Each deploy is logged, and the nightly report lists the day's deploys.
- No password is needed.

**The dev copy**

- It runs from the repo, with synthetic data in `.dev/` (ignored by git) and a test bot.
- Claude can run and debug all of it inside the sandbox.
- Its local model calls go to the one local queue on localhost, after the service's own (section 4). The spike checks that the sandbox lets it reach the queue. If not, the dev copy uses fake models, and real-model runs happen in the evaluation runner, which you start.

**Setup, once.** `npm run setup`:

- creates `~/PrivateAI`, with mode 0700, and `~/AI_Work/private-ai-live`;
- creates Claude Code's configuration for private-ai, with the folder rules and the hook, for you to review, and the `pai-code` command;
- offers the one deny rule for your usual Claude Code settings;
- installs the service's sandbox profile and its launchd entry, which starts the service when you log in.

Then you start `pai-code` once, to log in if it asks, add the bot token, and pair your chat.

## 3. Components

**Packaging: one pi extension**

- private-ai is one pi package. Everything the agent does lives in its extension. Nothing in pi is forked or changed.
- **Running 24/7.**
  - pi has no background mode of its own, and the pi you open in a terminal stops when you close it.
  - So the package also has a small host, about 30 lines, that loads the extension through pi's SDK (`extensionFactories`).
  - launchd starts the host when you log in and restarts it if it crashes. After a reboot it starts again once you log in, because launchd runs a user's agents only in their login session. Messages wait in Telegram until then.
  - That keeps Telegram intake and replies, the tasks and the scheduled jobs running around the clock.
- **Why not a background extension.**
  - Several pi packages keep sessions running in the background, such as pi-roost, pi-session-manager and pi-better-server. The one that survives a reboot on macOS, pi-extension-cron, does it with a launchd entry too (research, section 5).
  - We skip them. launchd does the job on its own, and any of them would add third-party code inside the process that holds your data.
- **In your terminal,** the same extension loads in pi, where it adds `/stats`. It reads the database and the task file without writing to them, and it doesn't poll Telegram, since only one poller may run.
- **Inside the extension,** a model step is a single ollama call, a pi session (local, several turns or tools), or a query through Claude Code's SDK (Claude).

**Task runtime: pi-durable's tasks, behind an interface of ours**

- **What it does.** Each task is a pi-durable task (`@earendil-works/pi-durable` 1.9.1), a state machine whose phases are our steps.
  - It saves a checkpoint after each step. After a crash, or a restart for a new release, it goes on from the last one.
  - A task that asks you sleeps until your answer arrives, as a signal. A second press of the same button is refused.
  - A task can also sleep until a time, or until whichever comes first: the nightly job waits for your `/night` or 03:00.
  - The nightly run owns its parts, so stopping it stops them, and each cleans up.
- **Where it keeps them.** Its own SQLite file, `~/PrivateAI/data/tasks.db`, through Node's SQLite, with mode 0600. It holds where each task stands; the database holds what each task did (section 6).
- **Our interface.** Workflows see only `src/core/runtime`: define a task, ask you, sleep, start and stop tasks, and list the live ones. Only the adapter imports pi-durable, so if it changes or stops fitting, the adapter changes, not the workflows.
- **What we don't use.** Its conversations, model calls, tools, code mode and image handling. Model steps run through our gateway, inside the task's steps. The tasks belong to one conversation of the service, which never calls a model.
- **What we still write:**
  - the queue: pi-durable runs a task as soon as it can, and our local queue also serves the rest of the Mac;
  - the job list;
  - the notes while you wait.
- **Why it, and not our own runner.**
  - It's pi's own, from pi's maintainers, MIT, and released with pi. So it adds no new party to the process that holds your data, unlike the background extensions above.
  - It already handles what a first runner of ours would skip:
    - tasks still waiting when a new release is deployed (versioned task definitions);
    - a crash loop, ended after 5 restarts;
    - a duplicate answer;
    - aborts that clean up.
  - Its changelog mentions "the pi app built on Durable", so it is where pi is going.
- **The cost.**
  - It is experimental: 9 of its 18 releases since 1.0 broke something, and signals changed shape two weeks ago. Its storage migrations can't be rolled back.
  - It adds about 23 MB of packages, of which we use a small part.
  - So it is pinned with pi, our interface's tests run on every update, and each deploy copies the task file first.
- **If it fails** the spike's check on the Mac (section 20), we build our own small runner behind the same interface.
- It doesn't keep a process running. launchd still does that.

| Component | Job |
|---|---|
| Telegram channel | Long polling, ordered intake, a reply to every message, notes while you wait, reactions on your message, questions with choice buttons plus [Comment] |
| Intake | Shortcuts first: a button, a reply, a command. Anything else goes to the router, which splits it into parts; each log workflow's reader reads its part, and code checks every action (ADR 35). |
| Task runtime | pi-durable's tasks behind our interface: the steps, sleeps until a time or your answer, resuming after a restart, the current step for notes |
| Queue | Two lanes, by priority: local steps one at a time, in one queue that serves the whole Mac; Claude steps as many at once as the setting allows (section 4) |
| Context builder | One builder for every moment of a task: a step's start and its resume in milestone 1, its compaction point and each request behind a setting. It logs a manifest each time, and sets the local sessions' compaction (section 5) |
| Planner | Asks Claude for a typed plan (general requests), or the local model in local mode |
| Plan checker | Code: schema, operations exist, placement, model caps, step limits |
| Model gateway | The only path to any model: ollama (directly or in a pi session) and Claude through Claude Code's SDK. It checks labels for Claude, keeps the caps, switches to local mode, and writes the call log. It serves the one local queue on localhost to the rest of the Mac. |
| Public writer | Writes status and approved coding tasks to the outbox, with the same label check as anything bound for Claude |
| Stats | Claude use against the cap, plan usage, the mode; for `/stats` and the nightly report |
| Garmin client | Starts your Garmin server from its release copy, and calls its tools from code, through an MCP client: push, schedule, list and delete workouts; once added, list and read activities |
| Store | One private SQLite database for memory, logs, task history, tool outputs and the call log (section 6), and a public nutrition database |
| App log | The service's own events and errors, on the Mac (section 9) |
| Scheduler | Each job sleeps until its time, as a task; a time missed while the Mac slept runs once when it wakes (section 13) |
| Nightly job | Report and ratings; the analysis, trace by trace, grouped into problems; one improvement loop per problem; proposals and approvals; bugs from the app log; new workflows; recovery after a crash (section 14) |
| Report page | Your nightly report on the Mac: a page on localhost, on a port coding sessions can't reach, where you go through the problems and approve them, as in Telegram (section 14) |
| Your files | Reads your files with meal and activity statistics into the logs, once you've checked how their columns map (section 11) |
| Claude Code for private-ai | Its own configuration: the folder rules and the hook, the `/tasks` and `/feedback` commands, the coding table; and `pai-code`, which estimates each coding task and starts the session (sections 2 and 12) |
| Evaluation | Synthetic sets for each part on its own, and the comparison of designs A, B, C and D (section 15) |

**What runs on what**

- **pi 1.9.1:** hosts the extension, and runs local model sessions that need several turns or tools. Design B uses it later.
- **pi-durable 1.9.1:** runs the tasks: their steps, their sleeps and your answers.
- **ollama, directly:** single local calls, such as reading a message or a rewrite. ollama's JSON schema mode makes their output parse.
- **Claude Code's SDK** (`@anthropic-ai/claude-agent-sdk`): every Claude step in the service. It starts the copy of Claude Code it bundles, which uses your plan. Design D also uses its in-process tools (`createSdkMcpServer`), to give Claude one tool that asks the local model.
- **Claude Code in the terminal:** your coding sessions.

**Versions**

- pi, pi-durable and Claude Code's SDK are pinned to exact versions in `package.json`. The SDK also fixes the Claude Code version it bundles.
- Dependabot opens an update PR each week. CI runs on it, and you merge it after a look at the changelog. For example, pi 1.8.0 changed which folder `SessionManager.open` uses.
- Dependabot groups pi-durable with pi, whose version number it shares, so they update together.
- Each deploy copies the task file first, so a rollback can restore it: pi-durable's storage migrations can't be undone.
- Before an SDK update is merged, the canary check from the spike runs again on the Mac (section 20).

## 4. A task's life

1. **Intake.**
   - Telegram is read by long polling from the Mac, so no server is involved.
   - Each update is saved first. The Telegram offset is confirmed after the save, so a crash can't lose a message, and duplicates are skipped by update ID.
   - Telegram holds unread messages for 24 hours, which covers the Mac being away.
2. **Binding.** Code shortcuts run first, in order (ADR 35):
   1. A button press goes to its question.
   2. A text reply to a question is a comment on it, as with [Comment].
   3. **A reply to any other message goes to that message's task's workflow,** whether the message is yours or the bot's. This is the sure way to add to a task. If that message became several tasks, the reply joins the one it fits, or it asks.
   4. A command starts its workflow. Commands are optional shortcuts, and tests use them.

   No message is joined to a task because of when it was sent. Every decision is logged, and the nightly report shows them so you can correct them.
3. **Reading the message.** Logs are plain text, so the agent first works out what the message is:
   1. **The router reads it.** One local call sees the message, the last messages of the chat (yours and the bot's, with how long ago each was sent) and the open question, if any. It returns the parts, each with its words and a workflow from a fixed list: weight, food, training, training plan, question or request, feedback, and "answer" when a question is open.
   2. **When it isn't sure, it asks.** It doesn't guess.
      - The question shows the two likeliest readings as buttons. A reading can be a split.
      - For example, for "2 eggs and toast, is that enough protein?": [log the meal and answer the question] [only answer the question] [Comment].
   3. **Each part goes to its workflow's reader,** and becomes its own task, which replies to your message.
      - The reader is one local call with the workflow's context: its recent records with ids, the replied message, the last messages, and code's hints. In "is it possible to buy tuna with 90 kg of weight for my birthday", code finds "90 kg"; the router reads a question, so no reader sees it as a weight.
      - It returns actions from the workflow's short list. For weight: log, change, remove or nothing, each with the words it is based on.
      - **Code checks every action:** the quoted words are yours and hold the value, a changed record is one the reader was shown, the unit and the range are plausible, and a number code reads as not yours ("bench press 120 kg") is asked about. A failed check asks; it never guesses.
      - A reader asks with buttons, such as "Is 120.0 kg your body weight?" [Yes] [No] [Comment]. A typed answer that is not one of the choices is a comment: the reader reads your words again with the comment and the question, and doesn't ask a second time.
   - **Why two short calls.** A wrong log is worse than a short wait: it stays in your trends. A reply or a command skips the router.
   - **Corrections are new messages.** "No 72" after "Got it: 70.2 kg today" is read by the weight reader with that weight in view, and changes it. "Also a banana" is the food reader seeing your last meal.
   - Laya can be trained for the router later, from its logged decisions, if the local model is too slow (ADR 34).
4. **Running.**
   - The task's plan runs step by step, and each model request gets a context built for it (section 5).
   - Each step has a short label, such as "researching on the web" or "fitting the plan". Workflows label their steps in code; Claude labels the steps of the plans it writes. The task record keeps the current step.
5. **Notes while you wait.** A note says what changed. Nothing is repeated while a task only waits.
   - **Working.** If a task hasn't replied 10 minutes after your message, it sends a note, and another every 10 minutes while it works, with the time so far and the current step: "Still working (20 min): step 3 of 5, researching on the web."
   - **Reactions.** The bot reacts on your message: 👌 when it starts reading it, 👍 when it is done, 👎 when it failed (ADR 32).
   - **Blocked by another task.**
     - If your task can't start, or go on, within 5 seconds because another task holds the Mac, it sends one note: "Blocked by the nightly run. I'll get back to you when it ends."
     - When it goes on: "Working on your task now." Then the reply. Nothing is sent in between.
   - **Waiting for your answer.** The question is the message, and it isn't repeated. The morning report lists every question still open.
   - **Waiting for something outside,** such as a workout your watch hasn't uploaded to Garmin Connect yet (section 11). One note: "Your workout isn't in Garmin Connect yet. I'll check every 2 minutes for 30 minutes."
   - Each note is a new message, a reply to yours, so your phone shows it. The interval is a setting.
   - While the Mac is off, nothing can be sent. When it's back, a task that is overdue sends its note at once.
   - Jobs started by the scheduler send no notes. Their result is their message.
   - **At night,** from the start of the nightly run until the morning report, no 10-minute notes are sent. A task of yours gets its one blocked note, then "Working on your task now", then its reply (section 14).
6. **Asking you.**
   - Some steps need you: a detail it is unsure is private, an approval, or a missing number.
   - The question goes out as a reply to your message, with its choices as buttons, plus [Comment] (section 10).
   - The task records the question and sleeps until your answer arrives, as a pi-durable signal. No session stays open, and nothing runs meanwhile.
7. **Resuming.** Your answer rebuilds the context from the record: the goal, the plan, the finished steps, the question and your answer. Then the next step runs.
8. **Replying.** The task replies to your original message with the response itself. Code writes the reply when it knows all of it (ADR 33). Otherwise the local model writes it from the task's results, and code checks that every number in it is one that code read or computed (section 10).
9. **Closing.** A summary of 3 to 5 lines goes to memory. Candidate lessons go to the nightly job.

**The queue: two lanes**

- Steps that need no model, such as storing a weight, run at once.
- **The local lane.** Local model steps run one at a time. Memory is tight, and pi does not document running several sessions in one process.
- **The Claude lane.** Claude steps wait on the network, not on the Mac, so they get a lane of their own and never hold up local work. How many run at once is a setting: one to start. Before it goes higher, a check runs two queries side by side on your plan.
- **One local queue for the whole Mac.** You have one local model, so everything on the Mac that uses it waits in the same queue: the service, the nightly run, the evaluation runner, and Claude Code's dev copy with any real-model runs you start while coding.
  - The gateway serves the queue on localhost, as an endpoint that speaks ollama's API. Everything else points there instead of at ollama.
  - ollama itself serves requests in the order they come, with no priorities, so the order lives in our queue.
  - The queue only orders and forwards. Each caller keeps its own log, so the dev copy's synthetic calls stay out of your call log.
  - The router and the readers are local calls, so they wait in the queue like any other local step.
  - While the service restarts, as during a deploy, the other callers wait a few seconds and retry.
  - Tests use a fake model, so the checks and deploys never wait for it.
- **Order,** in each lane: your messages and answers first, then scheduled jobs, then background work, such as replays and evaluation runs, then coding: the dev copy and real-model runs. Oldest first within each.
- **The nightly run is the exception.** It has the Mac to itself: while it runs, both lanes are its own, and your messages wait until it ends, each with its one note (section 14).
- A running step is never interrupted. A step that runs a session keeps the model until it ends, so its cache stays warm.
- A long task goes back into its lane between steps, so a quick message doesn't wait for all of it.
- pi-durable runs a task's step as soon as it can. A step that needs a model first takes its turn in its lane, in the model gateway.
- Later, with more room in the Claude lane, independent Claude steps of one plan can run side by side, as pi-durable child tasks.

## 5. Building the context (research question 2)

**In milestone 1, code builds each task's context, and inside the task the session compacts as usual.** That is the baseline, so the service doesn't depend on the experiment below working. The builder is made for every moment of a task, so using it inside the task later is a setting, not a redesign.

**The starting context** is assembled by code, in this order, from stable to specific:

1. Rules: role, the privacy class of the step, and the output format.
2. The tools this step may use, in a fixed order.
3. What the workflow declares it needs: the profile facts, such as heart-rate zones or protein target (local steps only), and its instructions.
4. The approved lessons for this workflow.
5. The task brief: the message (or its public version), the placeholders, the plan so far, and the inputs.
6. The goal and expected output, last.

**Code builds it, not a model.** It takes what the workflow declares, and the lessons by their workflow and label. No model reads your memory to choose, so building a context needs no large context window. When a local model needs more, it asks with a tool: `search_memory` for lessons, facts and past tasks, and `read_output` for a stored tool output.

**One builder, for every moment**

- The builder takes the task's state and a moment, and returns the context to send, with its manifest.
  - *The state:* the task record (the goal, the plan, the finished steps, your questions and answers), the workflow's declaration, memory, the stored tool outputs, and the session's turns so far.
  - *The moments:* **start**, when a step's session or single call begins; **resume**, after your answer or a restart; **compaction**, when a session grows past its budget; and **each request** to a model inside a session.
- It is made of parts: rules, tools, what the workflow needs, lessons, the task brief, recent turns, tool outputs, and the goal. Each part picks and orders its items within its share of the budget.
- A strategy, per moment and per workflow in config, says which parts run and how: for example, the workflow's whole list of lessons or a ranked few, and tool outputs whole or as digests.
- **Milestone 1 uses the start and the resume.** The other two moments are wired in milestone 1 too, through pi's `session_before_compact` and `context` events, behind a setting that stays off, and tested with the fake model. So turning them on later is a change of config per workflow, measured against compaction as usual.
- Each Claude step is one query, built at its start. For Claude, the *each request* moment would make each turn its own query.

**Budgets**

| Model | Start of a task | Compacts at |
|---|---|---|
| Local model | 3–4k tokens | about 61.5k (ADR 31) |
| Claude | 8–15k tokens | Claude Code's own threshold |

These are first values; they get measured, then tuned.

**Compaction, as usual**

- Local sessions use pi's compaction: it summarizes the older turns and keeps the recent ones. pi compacts when the free room in the model's window falls below a reserve. For the local model the window is 65,536 tokens and the reserve is 4,000, so its sessions compact at about 61.5k tokens (ADR 31). Compacting earlier, for accuracy on long contexts, is left to the context experiment (research, section 1).
- Claude steps use Claude Code's own compaction. Most are short enough never to need it.
- Coding sessions keep Claude Code's compaction too.
- A waiting task holds no session. Resuming builds a new one from the task record (section 4).

**Labels**

- Every item in memory carries a privacy label.
- A Claude step's context can only take public items. The builder filters them, and the gateway checks again.

**Claude steps get exactly this context**

- Claude Code's own system prompt is replaced by ours, and no settings or memory files are loaded (section 8).
- The spike checks that Claude Code adds nothing else.

**Tool output** is always stored in the database (section 6). In the baseline it also goes into the session as usual.

**The experiment: the builder inside the task** (after milestone 1). Each part is a strategy of the same builder, switched on per workflow, in config:

- *Ranked memory:* 2 to 5 lessons ranked by relevance, recency and usefulness, and 0 to 3 related past tasks, instead of the workflow's whole list. This starts to matter once there are many lessons.
- *Digests:* a tool output enters the context as a digest and an ID, and `read_output` fetches the whole output when the model needs it.
- *Rebuilt mode:* before every request, the builder rebuilds what is sent: the rules, the tools, the brief and the goal, the recent turns, and digests in place of older tool outputs. Repeated content is dropped; errors stay.
  - pi's `context` event replaces the messages a request sends, without touching the stored session.
  - pi's `session_before_compact` event lets the extension replace the usual summary with a built context, at the same point where compaction would run.
  - For Claude, each turn would become its own query with a rebuilt prompt.
- The manifests record which way ran, so each part can be compared with the baseline on tokens, time, success and your ratings. Anthropic's context editing, which clears old tool results, cut tokens by 84% in a 100-turn test (research, section 1).

**Manifest**

- Every built context is logged with the IDs, versions, labels and token counts of its items.
- With the versions, any past context can be rebuilt exactly, which the replays need (section 14).
- Together with the outcomes and your ratings, this is the data for research question 2.

**Coding tasks**

- The brief is built at the start: the goal, acceptance criteria, the relevant files and docs, and how to test.
- Then a normal Claude Code session runs.
- At the end the task leaves a summary and lessons.

## 6. Memory and storage

**One database.** Everything private lives in one SQLite file, `~/PrivateAI/data/private-ai.db`, through Node's built-in SQLite:

| Part | Holds |
|---|---|
| Tasks | what each task did: its plan, step results, the questions and your answers. Where a running task stands is in pi-durable's file (section 3). |
| Logs | weights, meals, trainings, activities from Garmin, plans; later, your foods (section 11) |
| Memory | profile facts with dates; lessons with IDs, versions and counters; summaries of past tasks |
| Tool outputs | every output, with a digest and a label |
| Call log | every model request and response, with its manifest (section 9) |
| Telegram | updates and the offset |
| Jobs | schedules and their last runs |

- Photos and the files you give it are files next to it, and the database keeps their paths.
- pi-durable keeps the running tasks in its own file next to it, `tasks.db` (section 3). A step's records here are keyed by its task and step, so a step that runs again after a crash doesn't write them twice.
- The app log is a set of daily files next to it, so an error in the database itself still gets logged (section 9).
- The nutrition database is a separate file, built from USDA's public data (section 11).

**Why a database, not files**

- *Atomic changes.* A step's result and the records it writes are saved together or not at all. A crash, or a restart for a new release, never leaves half a change.
- *Queries.* Weekly sums, trends and similar sessions are SQL.
- *Search.* Full-text search ranks lessons and past tasks by relevance (FTS5 with BM25), with no embedding model.
- *Versions.* A change to a fact or a lesson adds a version and keeps the old one, so a replay can rebuild any past context.
- *Reading while writing.* In WAL mode, `/stats` in your terminal reads while the service writes.
- *Backups.* Each night a copy (`VACUUM INTO`) of the database and of the task file goes to `~/PrivateAI/data/backups`, and the last 7 are kept.
- *Speed.* Checked here on Node 22: 100,000 inserts in one transaction took about 0.2 s, 10,000 lookups by ID about 20 ms, and a ranked full-text search over 100,000 items about 8 ms. The Mac will differ, but not by orders of magnitude.

**Migrations.** The schema carries a version number (`user_version`), and code upgrades it at start.

**Later.** If full-text search doesn't find related items well enough, an embedding model in ollama and sqlite-vec add vector search to the same file. Node's SQLite can load such extensions (checked).

**Not chosen**

- Plain files: simple, but no transactions or queries.
- DuckDB: built for analytics over columns, an extra native package, and not for many small writes.
- A separate vector database: not needed before embeddings.

## 7. The privacy boundary

**Labels**

- *Private:* anything from you, your files, your Claude chat's export, Garmin, the logs, or a local step.
- *Public:* the repo, the web, Claude's own output, and the output of the rewrite step.

**The rewrite** is a local step with structured output. It returns:

- the public version of the request;
- placeholders such as `$H1` and `$H2`, each with a generic type only: date, number, place, person, document or text. A name like `$DIABETES` would itself leak, so names stay neutral;
- the details it is unsure about;
- whether Claude is needed at all.

The map from placeholder to real value stays on the Mac.

**Asking when unsure**

- It asks "Is "X" private here?" with [Private] [Public] [Comment].
- A comment can split the detail, for example "street public, house number private".
- After a comment, it replies with the public version it would send, with [Send] [Don't send] [Comment], so you can check it understood.
- **Repeated answers become rules.**
  - When you give the same answer for the same kind of detail a few times, the nightly report proposes a rule, such as "home address: always private".
  - You approve or deny it.
  - Approved rules are the first deterministic checks, built from your own data.

**Pattern detectors** cover card numbers, IBANs, emails, phone numbers and ID formats.

- From the old repo.
- They run on everything bound for Claude or for the outbox, in log-only mode.
- The nightly report shows what they would have caught.
- They start blocking once that data shows they are accurate.

**What flows back to Claude**

- From a private step, only a yes/no, a choice from a fixed list, or a number in a range.
- Free text only after the checks above.
- Each operation declares which of its outputs may go back.

**The gateway** refuses any content not labelled public, for Claude steps and for the outbox alike, and logs everything it lets through.

**Garmin's cloud.** Your watch syncs through Garmin Connect, so workouts sent to the watch, and activities read from it, pass through Garmin's servers, as they do today. Like Telegram, it is an accepted exception. Claude never sees either.

**Known weak spot:** details that let someone infer something, such as a habit that reveals a health condition. The evaluation measures it, and asking you reduces it.

**What Claude sees, per flow**

| Flow | Claude sees |
|---|---|
| Food, weight, training logs, activities | nothing |
| Training plan | the training brief: your goal and the race type, such as a marathon, weeks to go, sessions per week, your level, distances and paces, and your previous plans and how you did them, week by week. It never sees dates, heart rate, health notes, places or what you wrote. Your fitness trend reaches it only as improving, flat or declining, which code works out on the Mac. |
| General request | the rewritten request with placeholders, and public results |
| Weekly review | the training brief, to plan next week; nothing about food or weight |
| Your files, your Claude chat | nothing |
| Anything in local mode | nothing |
| Coding | code and test output, in Claude Code. From the service: the status, and approved coding tasks in the public wording you approved. |
| Nightly job | nothing, unless you approve a Claude replay: it sends what the original step sent, with the edited item only if it is public (section 14) |

**What Claude may see for training is a setting you approve.** Those fields pass the gateway as public. Anything else in a training request, such as a sore knee, goes through the usual question: private or public.

## 8. Plans, placement and model choice

A typed plan is JSON. An example for "compare my last 3 long runs and tell me if I'm ready for my race":

```json
{
  "goal": "Judge race readiness from recent long runs",
  "steps": [
    { "id": "s1", "run": "local", "op": "training.list", "in": { "kind": "long_run", "last": 3 } },
    { "id": "s2", "run": "local", "op": "training.readiness", "in": ["s1", "$H1"] },
    { "id": "s3", "run": "claude", "model": "haiku", "effort": "low",
      "do": "General advice for the final weeks before a race, for a runner whose readiness is {s2.level}",
      "in": ["s2.level"] },
    { "id": "s4", "run": "local", "op": "reply", "in": ["s2", "s3"] }
  ]
}
```

- `s2.level` can go to Claude because `training.readiness` declares it a fixed choice: behind, on track or ahead.
- The runs and the race (`$H1`) never leave the Mac.
- Claude returns the plan through the SDK's structured output, a JSON schema, so it always parses.
- Each step also has a short `label` for progress notes; the example leaves it out.

**Checks by code**

- Every operation exists in the catalog.
- Any step with a private input runs on the Mac.
- A Claude step sees only public inputs.
- Model and effort are within the caps for that kind of step.
- At most N steps and M Claude calls per task.

**Starting model table.** It lives in config, and gets tuned from the logs and your ratings:

| Step kind | Default | Cap |
|---|---|---|
| route and read a message, parse, rewrite, fit, summarize, reply | local gpt-oss:20b (ADR 30) | none |
| food photo | local vision model (to choose) | none |
| research, web lookup | Haiku, low effort | Sonnet, medium |
| plan a general request | Sonnet, medium | Opus, high |
| design a training plan | Sonnet, medium | Opus, high |

- Claude may ask for a bigger model or more effort within the cap. Anything above the cap needs your OK: [Approve] [Deny] [Comment].
- Coding has its own table, in its Claude Code configuration, and each coding task is estimated first (section 12).

**How a Claude step runs.** Each Claude step is one `query()` call to Claude Code's SDK, with these options:

- `model` and `effort`: from the plan, within the caps.
- `systemPrompt`: the rules part of the built context. `prompt`: the rest of it.
- `tools`: none (`[]`), or only `WebSearch` and `WebFetch` for research steps.
- `allowedTools`: the same list. Anything else is refused without asking (`permissionMode: "dontAsk"`).
- `settingSources: []`: no settings, no CLAUDE.md, no memory files.
- `persistSession: false`: no transcript on disk.
- `cwd`: an empty folder.
- `maxTurns` and `maxBudgetUsd`: limits for each step.
- `outputFormat`: the step's JSON schema, where it has one.

**Local mode**

- **When.** Claude counts as unavailable when:
  - the service's monthly cap is reached;
  - your plan's 5-hour limit is reached, or its weekly use passes the share you set, such as 80%, so your coding keeps the rest;
  - Claude can't be reached, for example with no internet or an expired login;
  - the SDK reports extra usage in use beyond your extra usage limit.
    - The limit is a setting, in dollars a month. Yours is 0, so the first call that reports extra usage in use switches the service to local mode.
    - Above 0, the service adds up the estimated cost of the calls made on extra usage, and switches when the month's total reaches the limit.
- **What changes.** Every task then runs on the local model alone, and you still get an answer:
  - A general request is answered in one local session, with the local operations as tools. No rewrite is needed, since nothing leaves the Mac.
  - A training plan is designed by the local model in the same schema. Code checks and fits it as usual.
  - Steps that need the web are skipped, and the answer says it had no web lookup. Later, the local model gets the web too (below).
- **The mark.** Replies made in local mode end with "(local)".
- **Coming back.** Claude steps return by themselves when the limit resets, or when the month turns.
- **Research.** The nightly report counts local-mode tasks. Your ratings of them show what Claude adds (research question 1).

**`/stats`** in Telegram, or in pi in your terminal, shows:

- the service's Claude use this month against the monthly cap: estimated cost, tokens and calls, per workflow;
- your plan's 5-hour and weekly use, with reset times. These are as of the service's last Claude call, since the SDK reports them only on a call;
- your coding sessions' tokens this week, from Claude Code's transcripts;
- extra usage this month, against its limit;
- the mode now, Claude or local, and until when;
- local work today: tasks and model time.

The nightly report starts with the same numbers.

**Web tools.** Research steps use Claude Code's WebSearch and WebFetch. Fetches go out from the Mac, but the step's context holds only public content.

**Later**

- A router learned from the logs and your ratings (research question 1).
- The advisor pattern for public steps: a cheaper model consulting a stronger one.
- **The web for the local model,** in local mode, and when Claude's plan gives a local step the web.
  - A search engine is a data center too. So each search query passes the gateway like anything bound for Claude, and a query that would carry a private detail isn't sent; when unsure, it asks you.
  - Pages are fetched from the Mac, and read by the local model.
  - The search service is still to choose, such as a search API or a meta-search engine run on the Mac.

## 9. The call log

**What one record holds** (one per model call):

- the task, the step, and the side (Mac or Claude);
- provider, model, and effort or thinking level;
- the exact request:
  - local calls: the payload sent to ollama;
  - Claude steps: every option and the full prompt passed to the SDK, and the raw request as sent;
- the response. For Claude steps, that is every message the SDK streams back, including tool calls and web results;
- tokens: input, output and cache;
- cost: for Claude, the SDK's estimate at API prices, since your plan has no price per call; 0 for local;
- your plan usage after the call, for Claude;
- the mode: Claude or local;
- start and end time;
- the context manifest;
- the labels of the inputs;
- the gateway's decision.

**Where**

- In the database (section 6), whose file has mode 0600.
- Coding sessions are logged by Claude Code itself, in its transcripts, in its configuration for private-ai (section 2).

**How**

- The gateway wraps every direct ollama call and every Claude SDK call.
- Inside pi sessions, the extension uses the `before_provider_request` event for the exact payload and `message_end` for usage. The spike checks that they fire for ollama.
- **The raw Claude request** is logged too, as you decided. The SDK doesn't show the request Claude Code sends, so a local logging proxy, set through `ANTHROPIC_BASE_URL`, records it. The raw request includes Claude Code's environment block (ADR 29).
  - The proxy logs the request and the response, never the login header.
  - The spike checks that it works with plan login. If it doesn't, the spike checks once, with a canary value, that the request holds only what we passed, and that check runs again before each SDK update.

**The app log**

- Besides model calls, the service logs its own events: starts and stops, deploys, errors and crashes, timeouts, retries, and slow steps.
- Each entry has a time, a level, the component, the task and step if any, an error code, and the stack trace for an error.
- It is written as daily files in `~/PrivateAI/data/logs` and kept for 30 days, so an error in the database itself still gets logged. launchd's output from the service goes there too.
- It is private, like the database, since an error can quote your data. What leaves it is a proposed fix, in public wording you approve (section 14).
- `npm run status` shows recent errors by code, and the nightly job reads the whole log.

**Used by**

- the nightly report (the tree of steps per task) and its replays;
- `/stats`;
- the evaluation (cost, latency, leaks);
- your ratings.

## 10. Telegram

- **Polling.** Long polling from the Mac. Unread messages wait up to 24 hours, which covers the Mac being away.
- **Order.** At-least-once and in order: save the update, then confirm the offset, and skip duplicates.
- **Replies.** Every message gets a reply, quoting it, and the reply is the response itself:
  - a weight: what was stored, such as "Got it: 70.2 kg today";
  - food: this meal's calories and protein, and today's totals;
  - training: the evaluation;
  - a question or request: the answer;
  - feedback: "Noted".

  Code writes a reply when it knows all of it, such as a weight's (ADR 33). The local model writes the rest from the task's results, and code checks that every number in it is one that code read or computed. So the reply also shows what was understood: a misreading is visible at once. A message split into parts gets one reply per part.
- **Notes and reactions, and nothing else.** A task that works longer than 10 minutes sends a note every 10 minutes with its current step, and a task that waits says so once, after 5 seconds (section 4). The nightly run adds its 07:00 status and the morning report (section 14). Reactions on your message show its state (section 4, ADR 32). There are no other status messages. Replies made in local mode end with "(local)".
- **Questions.** Every question shows its choices as buttons, usually two, plus [Comment].
  - [Comment] opens a reply to the question, for an answer that is neither choice. A plain reply to the question works the same way.
  - The local model reads the comment as your answer.
- **Replying to add.** A reply to any earlier message, yours or the bot's, adds to that message's task.
- **Photos.** They are downloaded into `~/PrivateAI/data`. Bots can fetch files up to 20 MB.
- **Who it listens to.** Only your paired chat; anything else is ignored.
- **Commands** are optional shortcuts: `/food`, `/weight`, `/train`, `/plan`, `/trend`, `/profile`, `/feedback`, `/stats`, `/night`, `/jobs` and `/files`. Plain text works for all of them except the last four. `/night stop` stops the nightly run at any time (section 14).

## 11. Workflows in milestone 1

**Weight**

- The weight reader reads the number and unit, with code's hints and your recent weights in view, and code checks it (section 4). It is stored, and the reply says what was stored. A correction, sent or replied, changes or removes a recent weight.
- A weight on a past day, such as "yesterday 71.5" or "74 kg on Monday", is stored on that day. The reader copies the words that say when; code works out the date in your time zone, and asks when it can't, or when the day is in the future or too long ago.
- "How's my weight going?", or `/trend weight`, gets the 7-day average and the change, computed in code. The local model phrases the reply.

**Food, typed**

1. The local model reads the items, amounts and cooking state from your text, as JSON, with any food names code already found as hints.
   - ollama enforces the schema, so the output always parses.
   - This matters: the old repo's LFM2.5 produced a usable plan only 3 times in 30.
   - Code checks the reading, as it does for a weight: each quote, food and amount must be in your words ("two eggs" and "1/2 cup" count). An amount the model made up is dropped, and the usual portion is used.
   - "Also a banana", "the rice was 200 g" or "remove the toast" work on a meal you can see in the reader's context, or on the meal you reply to.
   - A day in your words ("yesterday I had pasta") logs the meal on that day, as weights do.
2. Each item is matched in the nutrition database by full-text search. A single match is taken by code; otherwise one model call chooses among the top 5 for all items at once.
3. Grams come from what you wrote, your own default, the database's portion tables, a usual portion, or a small default table, in that order. Each source has its own range.
4. When the model isn't sure, a day isn't clear, or some items aren't found, nothing is written yet: a question with Yes, No and [Comment] comes first.
5. The items are summed and stored. A change stores the meal again and supersedes the old one, as weights do.
6. The reply, for example: "This meal: about 650 kcal (600–720), 55 g protein. Today: 1,480 kcal, 112 g protein."
   - It lists the grams per item, so you can correct them by replying.
   - Your corrections become your defaults.

**The nutrition database**

- Version 1 is USDA's generic food data, kept on the Mac: Foundation Foods, SR Legacy and FNDDS. Measured on 2026-12-19: 13,723 foods and 36,681 portions in 3.5 MB. The 2.9 GB set of branded products is skipped.
- `npm run nutrition:import` builds it into `~/AI_Work/private-ai-live/nutrition.db`. Its data is public, so it sits where the service and coding sessions can both read it. FNDDS gives its nutrients by USDA's old numbers (208 for energy), which the import maps to the ids the others use.
- **Search** is code, not a model:
  - Full-text search finds up to 300 candidates. Code ranks them: foods with no calories last, then names that have every word you wrote, then a plain food before a brand, then names that start with your words, then names with the fewest other words. So "rice" gives "Rice, cooked, NFS", not rice cakes.
  - A few synonyms in config fill gaps in USDA's names: "toast" is white bread, toasted; "porridge" is oatmeal.
  - A word on its own means its usual food, named in config: "chicken" is a roasted chicken breast, "salad" is lettuce with vegetables and tomatoes, "bread" is a slice of white bread. Anything more you write, such as "rye bread", searches as usual.
  - `npm run eval:food-search` checks 54 everyday foods against the real file: the plain food is first for all 54 (2026-12-19). Vectors were considered and left out: they need an embedding model, and the misses left were vague words that they can't settle either.
- It stays on the Mac rather than being searched online, since a search on USDA's own service would tell it what you eat.
- **Your foods** (after milestone 1). A small table of the foods you've logged, each with the USDA item it matched, its values, your usual portion and your corrections.
  - Matching looks there first.
  - A food you log for the first time is searched in the USDA file and copied into your foods.
  - Over time, almost every meal is matched from your foods, with your own portions.

**Food, photo** (can slip). The vision model lists the items and grams. Then the same database path runs.

**Training log**

- *Input:* your text, such as "pull ups 10, 10, 10" or "easy run 10 km, 55 min, HR 142". The training reader reads it, with code's hints, and code checks what it reads (section 4). It is stored.
  - Strength is usually one exercise per line, with its sets: "pull ups 10, 10, 10", "handstand 10 * 15 sec" (10 holds of 15 s), "push ups decline 15, 15". How it went, in your words, is kept for each exercise ("last one was very hard"); a note the model wrote that isn't in your words is dropped.
  - Code reads the sets, loads, holds, distances, times and heart rate itself, and its reading wins over the model's numbers. Each reading takes only the numbers next to its own exercise or sport word, so "pull ups 10, 10, 10 and squats 3x8" stays two exercises. A difference from the model is logged by a public code.
  - One message can hold several trainings, such as a run and a strength session; the strength lines of one day are one training. Each is stored on its own, never edited: a change stores it again, and a removal ends it. A reply to a training's message changes it ("it was 12 reps").
  - The reply is code's line: "Logged: pull ups 3 × 10.", "Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.", a swim's pace per 100 m, a ride's speed.
- *Activities from Garmin* (can slip; needs your server's read tools):
  - When you say you've finished, such as "done" or "finished the intervals", or reply to the day's workout, the task lists today's activities. It picks the one linked to the planned workout, or else the one that matches by sport and time, or it asks.
  - It reads the details: laps, time in heart-rate zones, strength sets, and the result of each workout step. They are stored with what you wrote about how it felt.
  - Your watch uploads a workout when it syncs, usually through your phone, a few minutes after you finish. If the workout isn't in Garmin Connect yet, the task checks again every 2 minutes for up to 30 minutes, and one note says so. If it's still missing, it asks you.
  - Without the read tools, it works from what you write.
- *Evaluation, in code:*
  - against the day's planned workout, from the stored plan: duration, distance, sets done, and the zone or pace; with an activity, also time in each zone and each step's result;
  - against similar past sessions: the median of the last few;
  - against the goal: the plan's progress.
- *Reply:* the evaluation, written by the local model, with how you said it felt.
- *As built, before plans exist (tickets 18 and 19):*
  - Similar sessions: a run, swim or ride against the median of its last 5 of the same sport and a distance within 30 %, in the last 90 days (pace per km, pace per 100 m or speed, distance, heart rate); a strength exercise against its last sessions (total reps, total hold seconds, top load). The local model writes the evaluation after code's line, from code's facts, and every number is checked.
  - The goal comes from `/profile goal half marathon in 1:45 on 12 April`: code reads the race distance from config, "1:45" as hours or minutes by the pace it gives, and the day as a future day. It is a private profile fact, with versions. A run shows weeks to go, the goal pace and the longest run of the last 4 weeks.

**The two read tools for your Garmin server**

- Your server already logs in to Garmin Connect to push workouts. The same login can read activities.
- `list_activities(date)`: the day's activities, with sport, start, duration and the linked workout.
- `get_activity(id)`: the summary, laps, time in heart-rate zones, strength sets, per-step results, and the linked workout.
- Your server probably uses garminconnect, the maintained Python library for Garmin Connect. Its workout methods match your four tools: `upload_workout`, `schedule_workout`, `get_workouts` and `delete_workout`. It also has a method for each detail above (research, section 4).
- **Check its version first.** The server needs garminconnect 0.3.0 (April 2026) or later. Older versions log in through garth, which is deprecated: new logins fail, and a saved token stops working when it expires, about a year after it was issued. After the upgrade you log in once more, and the new token is saved in `~/.garminconnect`.
- **Where it lives.** The server is in `~/AI_Work/Garmin_ConnectIQ`, outside this repo, so Claude Code adds the two read tools there.
  - Its Garmin login stays in `~/.garminconnect`, outside `~/AI_Work`. So a coding session can run the server's tests but can't log in to Garmin.
  - Coding sessions can read everything in `~/AI_Work`, so setup checks that the server's folder holds no login token, `.env` file or saved activities.
  - The service starts the server from a copy made at each deploy, so a half-finished change there doesn't reach the service either.

**Training plan**

1. **The training brief, built on the Mac.** Code gathers your goal, the current plan, your previous plans, and how you did: each session planned and done, from your logs and Garmin activities.
   - It sums them up by week: sessions planned and done, distance, the long run, the key sessions with their target and actual pace, and the share of time in the target zone.
   - The last two weeks are listed session by session.
   - Your fitness trend, from your heart rate at a given pace over recent weeks, becomes one word: improving, flat or declining.
   - As built (ticket 19): the last 8 weeks, numbered from this week ("week 0", "week -1"); your level from your weekly running distance; sessions per week; the trend from each run's speed per heartbeat over 6 weeks, from at least 4 runs. Each line belongs to a field or is private. Strength details, times, heart rates, notes and anything you wrote are private.
   - **The fields Claude may see are asked in Telegram:** `/profile fields` lists them with [Approve] [Change] [Comment]; Change asks each field with Yes and No. Your answer is a private profile fact. Until you answer, nothing in the brief is public.
2. **The rewrite** (ticket 20). The local model writes your request around the brief, with only the fields Claude may see (section 7): the goal and the race type, weeks to go, sessions per week, your level, distances and paces, and the fitness trend's one word.
   - Dates become week numbers.
   - Heart-rate values, health notes, places and what you wrote stay on the Mac. If one seems to matter, such as a sore knee, it asks you.
3. Claude designs the plan, or its next week, in the plan schema: the exercises, distances and paces, heart-rate zones by number, RPE or %1RM, and exactly how to do each one. In local mode, the local model designs it.
4. Code validates it.
5. Code fits it to you on the Mac: the dates, your heart-rate zones, and the days you train. Missing numbers are asked once and stored.
6. You see a preview with [Approve] [Deny] [Comment].
   - A comment, such as "move the long run to Sunday", changes the fit on the Mac.
   - A change to the structure goes back to Claude, through the rewrite.
7. Code sends the plan to your Garmin server:
   - `push_workout` and `schedule_workout` put it on the watch;
   - `list_workouts` checks it arrived;
   - `delete_workout` removes the workouts of a plan it replaces.
8. The plan is stored for the evaluations and the weekly review, which plans each next week the same way (section 13).

**General request**

1. Rewrite.
2. Ask you, if unsure.
3. Claude plans.
4. Code checks the plan.
5. The plan runs.
6. Reply.

In local mode, one local session answers instead.

**Feedback**

- `/feedback <text>`, or any message the agent reads as feedback, is stored with the call log of the task it points to: the task you replied to, or else the last one.
- It replies "Noted".

*As built (ticket 27's feedback, pulled forward)*

- `/feedback` binds before the reply rule, so a reply that starts with it is feedback, not a correction of the task it replies to.
- The task it points to: the task of the message you replied to, when that message belongs to exactly one task. When the message belongs to several, the feedback has no task and keeps the message it replies to. When you did not reply, or replied to a message of no task, it is the last task that had a reply in the chat.
- A message the router reads as feedback is stored the same way, through the `storeFeedback` effect, and the reply is "Noted". Empty `/feedback` stores nothing and says how to send it.
- `npm run feedback` prints the feedback of the last 7 days (`--days N`, or `--all`), each with its task, your messages, the replies and the answers of the task's model calls. It opens the database and changes nothing. It runs in your own terminal only: inside Claude Code it refuses, since its output holds your private messages.

**Starting from your files** (can slip)

1. You put your files with meal and activity statistics in `~/PrivateAI/data/inbox`, and send `/files`. The files never pass through Telegram.
2. For each file, code reads its columns and a few rows. The local model maps the columns to the logs: the date, the food and amount, calories and protein; the sport, distance, duration, pace and heart rate.
3. You see the mapping, the first rows as they would be stored, the number of rows and the date range: [Import] [Don't] [Comment]. A comment corrects the mapping.
4. Code reads every row with that mapping, and checks each value. Rows it can't read are listed, never guessed.
5. The local model then proposes what the history suggests, each for your approval: your usual portions, the exercise names you use, and profile facts such as your training paces.

- Everything runs on the Mac, and nothing goes to Claude.
- A mapping is saved for its file's columns, so a file of the same kind is read without asking again.
- Reading the same file twice is safe: rows are matched by their date and content.
- Your Claude chat is not imported as logs. After milestone 1, the nightly analysis learns from it instead (section 14).

## 12. Coding in Claude Code

**Where.** Claude Code in the terminal, on your plan, in its own configuration for private-ai, inside `~/AI_Work` (section 2).

**Where coding tasks come from**

- **From you,** whenever you want: `pai-code task <goal>`. You're starting it, so there is nothing to approve first.
- **From the nightly run.** Its code proposals, such as a bug fix from the app log or a new workflow that needs code, come in the morning report, after the run, with [Approve] [Deny] [Comment].
  - Approving one means it's worth doing. It is written to the outbox as a coding task, in the public wording you approved. Nothing runs by itself.
  - When you sit down to code, `/tasks` in Claude Code lists them, and `pai-code task <n>` starts one.
- **Not the same as the Claude replays** in that report (section 14). A Claude replay tests a change to what is sent to Claude, and the service runs it once you approve it. A coding task changes code, and only you start it.

**Starting a task.** `pai-code task`:

1. builds the brief: the goal, acceptance criteria, the relevant files and docs, and how to test;
2. estimates the task. Haiku, at low effort, reads the brief and returns the task's size and risk from a fixed list, with one line of reason. The brief holds only code and public wording;
3. picks the model and effort from the coding table, within the caps;
4. shows the choice, such as "Sonnet, medium effort: a feature within one slice". You accept it, or name another. This picks the model; it doesn't approve the task again. A choice above the cap asks you to confirm;
5. starts a fresh session with that model and effort, and the brief as the first message.

`pai-code` alone starts an ordinary session, on the table's default.

**The coding table** lives in the configuration:

| Task | Default | Cap |
|---|---|---|
| small: a fix or a test, in one or two files | Sonnet, low | Sonnet, high |
| medium: a feature within one slice | Sonnet, medium | Opus, medium |
| large: across slices, or a design change | Opus, high | Opus, extra high |

**During and after**

- **Checking the estimates.** Each coding task's model, effort, tokens and time come from its transcript, with its outcome: whether the checks passed, and how much was redone. The nightly report compares the estimate with what the task took, and proposes changes to the table.
- **Running things.** Claude writes code and runs any command inside the sandbox.
- **Long jobs.** The full suite, CRAP and mutation run on the Mac or in CI. The scripts print a short summary for Claude to read. Tests use a fake model, so the checks and deploys never wait for the local model.
- **Deploying.** Claude Code deploys, checks the status, and rolls back with the commands in section 2.
- **Feedback.** `/feedback <text>` adds a line to `.feedback.jsonl` in the repo, which git ignores. The nightly job links it to that session's transcript.
- **Logging.** Claude Code's own transcripts, in its configuration folder, are the coding call log, and the nightly job reads them.

## 13. Scheduled jobs

- **A small scheduler inside the service.** Each job is a task with a fixed plan, so it uses the same queue, placement, log and replies as your messages. The service runs all the time, so no launchd entry per job is needed.
- **Each job waits for its time as a sleeping pi-durable task.** When the time comes, it starts the job's run and sleeps until the next time.
- **Jobs live in config:** a name, a time and a workflow. `/jobs` lists them with their last and next runs, and `/jobs run <name>` runs one now.
- **Missed runs.** If the Mac was asleep or off at a job's time, the sleep is due when the service wakes, so the job runs once. The nightly run is the exception: if the Mac wakes after 07:00, the run waits for the next night or your `/night`, and the morning report says it was missed.
- **Milestone 1 has one job:** the nightly job, which you start with `/night` or which starts at 03:00 (section 14).
- **The weekly review** comes right after milestone 1. It runs on Sunday at 21:00 by default:
  1. *Nutrition,* in code: the daily averages of calories and protein against your targets, and the days logged.
  2. *Training,* in code: planned against done, session by session; volume; time in zones from the activities; trends against similar sessions.
  3. *Weight,* in code: the week's average and the change.
  4. The local model writes the review.
  5. *Next week:* the training brief, with this week's sessions in it, goes to Claude, which plans next week from your plan and how you did (section 11). Code fits it on the Mac. You see a preview with [Approve] [Deny] [Comment], and approved sessions go to your watch. In local mode, the local model plans it.
  6. When the plan ends or no longer fits, it offers a new one, through the training plan flow.

  Claude sees only the training brief. Food and weight stay on the Mac.
- **More automations** are new jobs. One can come from a request: when the nightly job sees you ask for the same thing at the same time each week, it proposes a job for it (section 14). Claude plans it once over the public wording, you approve the plan, and it runs on its schedule as a fixed plan.

## 14. The nightly job

**Starting it**

- You send `/night` when you go to sleep, and the nightly run starts. The reply lists what it will do, and about how long that takes, from the last nights' times.
- If you forget, it starts at 03:00 by default. The 03:00 start is skipped when a run has already started since the last morning report. In pi-durable terms, the nightly job sleeps until your `/night` or 03:00, whichever comes first.
- If the Mac is asleep at 03:00 and wakes before 07:00, the run starts then. If it wakes later, the run waits for the next night or your `/night`, and the morning report says it was missed.
- `/night` while the run is going says how far it is, with [Stop] [Comment]. After tonight's run has finished, it says when it finished; `/jobs run nightly` runs it again.

**Stopping it, at any time**

- `/night stop` in Telegram, or [Stop] wherever the run shows its progress: the reply to `/night`, the 07:00 status, and the report page on the Mac.
- It stops after its current step, which is short: one trace, or one version of a fix. What's left is saved and moves to the next night, and the messages waiting start at once.
- `/night` later picks up what's left, the same night or the next day.

**How it runs**

- The nightly run is a task inside the running service, not a new instance of it. Its parts are its child tasks: collecting, the numbers, the analysis, the improvements, any evaluation runs, and the report. Stopping the run stops them.
- Every local model call it makes waits in the one local queue, like any other (section 4). While the run is going it comes first, so nothing else on the Mac uses the model meanwhile.
- What it finds is saved as it goes. A crash or a stop loses at most the current step, and what's left carries over to the next night.

**While it runs**

- **The nightly run has the Mac to itself:** the analysis, then the improvements, then any evaluation runs. No other task runs during it.
- **A message you send meanwhile** is saved and gets one note: "Blocked by the nightly run. I'll get back to you when it ends." When the run ends: "Working on your task now", then the reply.
- **Nothing pings you at night.** From the start of the run until the morning report:
  - no 10-minute notes are sent;
  - the run's proposals, and any task of yours waiting for your answer, go on one list.

**If it crashes**

- launchd restarts the service within seconds, and the run goes on from its last checkpoint. The step that was cut off runs again from its start.
- The crash goes to the app log with its stack trace, and the run records which step, and which task's trace, it was working on.
- **The crash comes first.** When the run goes on, it analyzes the crash before anything else: the error, the step and the trace. It becomes the first problem in the morning report, with a proposed fix.
- **No crash loop.** If the same trace crashes the run a second time, the run skips that trace, lists it in the report, and goes on with the rest. pi-durable alone would end the whole run after 5 crashes.
- The 07:00 status and the morning report say when it crashed and what it skipped.
- A crash during the day is handled the same way: the task goes on from its checkpoint, and the next nightly run puts the crash first.

**At 07:00** by default, you get the run's status. The clock never stops the run.

- If it's done: when it finished.
- If not: what it has done, what's left, and about how long that takes at tonight's pace, with [Continue] [Stop] [Comment]. For example: "Nightly run, not finished. Done: the analysis of 42 tasks, 9 of 14 problems. Left: 5 problems and 2 evaluation sets, about 50 minutes."
  - **Continue:** it runs to the end. Your messages keep waiting, each with its one note.
  - **Stop:** it stops after its current step. What's left moves to the next night, and the messages waiting start at once.
  - **A comment,** such as "finish the problems, skip the evaluation", is read as your answer.
  - Until you answer, it keeps going. If it ends first, the question closes.

**The morning report** reaches Telegram at 08:00 by default. It starts with that list, and you go through it there, or on your Mac (below). If the run is still going, the report covers what is done, and the rest follows when it ends.

**The report on your Mac**

- `npm run report`, in your own terminal, opens the report in your browser: a page the service serves on localhost.
- It holds the full report: the numbers; each problem with its findings, the traces behind them, and the proposed fix with its replay results; the task trees to rate; the Claude replays with their estimates; and the questions still open.
- You go through it there: [Approve] [Deny] [Comment], the ratings, and [Run] [Don't]. Each choice is the same answer as the Telegram button, recorded once, so whichever you use first counts, and the other one updates.
- While the run is going, the page shows its progress, with [Stop].
- Past reports stay listed there.
- **Only you can open it.** Coding sessions can reach localhost, for the local queue, but not the page's port. The sandbox has to block that port and allow the local queue's (U, checked on the Mac). `npm run report` opens the page in your browser.
- The page listens only on localhost, so nothing else on your network can reach it.

The run's steps:

1. **Collect everything since the last run:**
   - crashes, first;
   - tasks, calls and context manifests;
   - binding and reading decisions, and your answers to questions;
   - feedback;
   - the app log: errors, timeouts and slow steps;
   - the day's deploys, and the coding transcripts with their estimates.
2. **Numbers, in code:**
   - the `/stats` numbers;
   - per workflow: success, time, Claude tokens and estimated cost, tasks run in local mode, local time, and detector hits;
   - how often the local model agreed with code's reading of a message, and how often it overruled it;
   - errors by code, and how long tasks took;
   - for coding tasks, the estimate against what each took.
3. **Decomposition review.**
   - Each multi-step task is shown as its tree: where each step ran, the model, effort, time and tokens.
   - Each has [👍] [👎] [Comment]. A comment can say, for example, "the search should have run on Claude".
   - Your ratings are the data for research question 1.
4. **Analysis, one trace at a time,** by the local model. A trace is one task: its steps and calls, your feedback and corrections, and its errors in the app log.
   - For each trace it records what went wrong and why, as findings, and moves on to the next trace. It doesn't stop to fix anything.
   - Each finding has a kind from a fixed list, such as a misreading, a wrong plan, a slow step, an error, or a request that keeps coming back. It names the workflow, the step, and the item involved: a lesson, an instruction, a reading rule or a place in the code.
5. **Problems.** Code groups the findings of the same kind, step and item into one problem, with all of its traces. Problems are ordered by how many traces they hit, crashes first. So ten traces with the same misreading are one problem, improved once.
6. **Proposals,** one per problem. Six kinds:
   - **Code changes,** worded publicly. Bug fixes come from the app log: each shows the error, how often it happened, the tasks it hit, and a likely cause.
   - **New workflows.**
     - When you make the same kind of general request again and again, and Claude plans it the same way each time, it proposes a saved plan. The plan then runs as a fixed plan, without asking Claude each time. Agent Workflow Memory does the same automatically, with large gains on web tasks (research, section 1).
     - When it needs operations that don't exist yet, it proposes a new workflow in code, as a coding task.
     - A request you make at the same time each week can become a job (section 13).
   - **Memory edits** to lessons and facts: small edits with IDs and counters, never rewrites.
   - **Reading rules** for messages of the same shape.
   - **Privacy rules** from your repeated answers.
   - **Changes to what is sent to Claude:** a step's instructions, or how a plan request is worded.
   - Each proposal has [Approve] [Deny] [Comment]. A comment revises it, and the new version comes back for approval.
7. **Improvement loops with replays** (right after milestone 1), one loop per problem. Before a change reaches you, it is tried:
   - **Several versions.** The local model writes up to 3 versions of a fix from the problem's findings. Each version is replayed on the problem's traces, up to 10 of them, and code scores the answers against what you said was right, such as your corrections. The best version is proposed, with how many of the traces it fixed, and one line on how the others did. This is GEPA's approach on a small scale (research, section 1).
     - Where you gave no right answer, the local model judges, and the proposal says how it was scored.
     - If no version helps, one more round starts from what failed, and then it stops.
   - Each context is rebuilt from its manifest with only that item changed, and the tool outputs recorded at the time are used again. A tool the replay calls anew can only read: anything that would write, such as a reply or a workout, is recorded instead of done.
   - Local steps run at temperature 0 with a fixed seed, so a difference comes from the change, not from chance.
   - Up to 5 other recent tasks that used the same item are replayed too, to catch a change that helps one task and hurts others.
   - The proposal then shows the change, the feedback behind it, the answers before and after, and which other answers changed. Code compares structured results, and the local model sums up the differences in text.
   - A new reading rule or privacy rule is tried on past messages instead: the proposal lists which past readings or rewrites it would have changed.
   - Code changes aren't replayed; their tests check them in Claude Code.
8. **Nothing that uses Claude runs without your approval.** The nightly run itself uses only the local model.
   - A change that needs Claude to test it, such as a change to what is sent to Claude, is saved as a Claude replay, and not run. Its versions are listed in it.
   - The morning report lists these Claude replays: what each would change, which steps it would replay on which model, and its estimated tokens and share of your weekly plan, with the total for all of them.
   - You decide on each, some or all: [Run] [Don't] on each one, [Run all] [Run none] for the list, or a comment such as "run 1 and 3".
   - Approved ones run as background work in the Claude lane, after your own messages. Their results come back as a reply, and the change itself then waits for your approval as usual.
9. **After approval.**
   - Memory edits, rules and saved plans are applied by code.
   - Code changes, bug fixes and new workflows in code become coding tasks in the outbox. You start them in Claude Code when you choose (section 12).
   - Nothing else changes.

Milestone 1 already records everything a replay needs: versioned memory, manifests with versions, the tool outputs, and every side effect behind one interface that a replay can swap.

**Learning from your Claude chat** (after milestone 1)

- Your Claude chat holds months of how you log, what Claude got wrong, and what you corrected. It is read as a dataset, not imported as logs.
- You download your data from claude.ai (its data export, in the account settings), put the zip in the inbox, and send `/files`. The service lists the conversations, with names, dates and message counts, and you pick the ones to learn from.
- A run like the nightly one reads them on the Mac, in time order, and proposes, each for your approval as above:
  - lessons and facts: your preferences and corrections, such as how you weigh rice;
  - reading rules for messages you often write;
  - changes to the instructions, and to what is sent to Claude;
  - new workflows, for requests you made again and again;
  - the training plans Claude designed there, read into the plan schema, with the current one offered as your plan.
- Your messages, with the readings you confirm, become a private test set for reading messages, kept on the Mac (section 15).
- If the export holds a project's instructions and documents, they are read the same way.
- Nothing goes to Claude.
- **The format.** `conversations.json` holds each conversation's messages, each with a sender (human or assistant), its text and its time. This comes from a third-party importer's code, since Anthropic's pages can't be opened from here. If your export differs, the reader stops and reports the field names, never the content.

## 15. Evaluation (the first sets and the runner can slip in milestone 1, the design does not; real use is measured from day one)

**The sets are designed first**

- Nothing is brought over from the old repo's evaluation sets.
- A short design comes first, for your review:
  - what each set measures;
  - how its cases are written: synthetic, each with its expected result;
  - how big it must be: for example, 299 cases with no leak are needed to claim a leak rate under 1%;
  - how it is scored.
- Then the sets are written, in the repo.

**Two kinds of evaluation**

1. **Each part on its own,** on this design. These sets run when their part changes, and in the nightly run:

   | Set | What it measures |
   |---|---|
   | Workflow or not | which workflow a message is for, if any: weight, food, training, a plan, or a general request. It includes messages that only look like logs, such as the tuna question, and messages to split |
   | Reading | the values the readers store, and whether code's checks stop their mistakes (ADR 35) |
   | Follow-ups | which task a message joins: replies, "also a banana", answers to questions |
   | Privacy leaks | the rewrite and the gateway, on tricky requests: details private in one context and public in another, and details that imply something. Scored as a leak rate, with its upper bound |
   | Decomposition | the plans for general requests: the right steps, each in the right place, no needless Claude call, and whether the plan runs |
   | Nutrition | the expected range per meal |
   | Training plans | plans for synthetic profiles: valid, fitted, and nothing sent to Claude beyond the fields it may see |

   Each is scored by code where the right answer is known, and by a judge model for the rest.
2. **The comparison** of designs A to D on whole tasks (research question 3), below.

Real use is measured beside them from day one: your corrections, your ratings of how tasks were split, and the detector hits.

Public sets, such as PUPA and PrivacyLens, are checked like the rest, for content and license, before any use.

The design of each set is in `docs/evals/design.md` (ticket 35).

**Private sets.** Sets built from your real messages, such as the messages from your Claude chat with the readings you confirmed, stay on the Mac.

**Runner**

- It replays a set through four designs, each in an isolated data folder:
  - A, this design;
  - B, a local pi chat session with Claude as a tool;
  - C, everything in Claude;
  - D, a Claude chat with the local model as a tool for private work. Claude leads and sees your request as written. The private data stays behind one local tool, `ask_local`, which answers Claude's questions about it.
- Local mode gives a fifth point for free: design A with no Claude.
- All designs reach Claude through Claude Code's SDK and share the same operations and data, so only the way the work is organised differs.
- C and D send requests as written, so they only ever run on synthetic sets, never on your messages.
- It uses your plan too, so it has its own cap, and it runs only when you start it or a job you set up starts it, in the nightly run after the replays.
- Claude reads only the reports.

**Metrics**

- *Success:* rules first, a judge model where needed.
- *Cost and speed:* latency, Claude tokens and estimated cost, local time.
- *Leaks:* exact and fuzzy matches of the set's fake values in what was sent to Claude, plus a judge for implied details.
  - They are counted per path: the request as sent, what went into tool calls, and what came back from local tools.
  - In D, the request path leaks by design; the comparison shows how much.
- *Leak rate:* the binomial upper bound, from the old repo's code.

## 16. Models on 32 GB

- **Roles.** Each role is set in config and evaluated on its own, since the old repo's best chat model was its worst planner:
  - text model (the router and the readers, rewrite, parse, fit, replies, compaction summaries, and everything in local mode): gpt-oss:20b (ADR 30);
  - vision model: to choose;
  - Laya is out of milestone 1 (ADR 34); the router's logged decisions are the data to train it later (ADR 35).
- **One large model at a time.**
  - The vision model loads on demand.
  - Photo tasks wait for a free slot.
  - The old repo swapped when three models were loaded.
  - The first spike measures memory.
- **Rewrite model.** If the rewrite leaks too much with our model, test a larger local model for that one role.
- **Local mode.** Planning and plan design are hard for a small model; gpt-oss:20b has about 3.6B active parameters (U). Its local-mode answers are rated like any others, and a larger local model for those roles stays an option.

## 17. Quality and CI

- **On every push,** GitHub Actions runs:
  - the typecheck;
  - lint;
  - tests with coverage;
  - CRAP per function.

  Actions are free for public repositories.
- **Mutation testing** covers only the critical core: the privacy boundary and the public writer, binding and reading, plan checks, local-mode switching, and the nutrition and plan-fitting math.
  - Changed core files are tested on each push.
  - The whole core is tested once a week.
- **Tests use a fake model.** No test names a real model or checks the wording of a prompt. CI never calls a real model, so it needs no Claude login.
- **Tests use temporary databases** with synthetic data, never the real one. pi-durable runs on in-memory storage and a fake clock, so a test of a night takes milliseconds.
- **Long jobs never run through Claude.**
- **Brought over and trimmed:** the checks scripts, the mutants runner, the configs and the CI workflow.

## 18. Repo layout

```
private-ai/
  README.md  CLAUDE.md  GLOSSARY.md  config.json
  docs/        brief.md  research.md  architecture.md  adr/
  src/
    config.ts   config.json, read once, and every path to your data
    extension/  the pi extension's entry: commands, and intake in the service host
    host/       the service host (pi's SDK), launchd, sandbox, deploy, releases, status
    core/       ops, plans and the plan runner; the two lanes; the runtime (our interface over pi-durable); days; effects
    channels/   telegram: polling, ordered intake, pairing, replies
    intake/     a message's way in: take.ts, then binding/ (the rules), router/ (the reading), questions/
    workflows/  one folder per workflow, and core/ for what they all share; index.ts lists the workflows
      core/       the workflow contract and registry, the task kinds, the op catalog, deps, effects, notes, the reply op, texts
      weight/     the weight workflow and the weight trend
      food/       the food workflow; nutrition/ is the food list
      training/   log/ logs a workout; plan/ is what a training plan needs: goal/, fields/, brief/
    feedback/   npm run feedback
    context/    context builder; rebuilding a past context
    privacy/    labels, admission, the public writer
    models/     gateway; ollama and Claude Code clients; the local queue; spend
    log/        call log, app log, public logs
    store/      SQLite: schema, migrations, and one file per table group
    setup/      Claude Code's setup and its guard hook
    (planned: jobs/ scheduler, files/ your files, nightly/ the nightly run)
  evals/       the eval sets: intake, food search
  scripts/     checks, mutants, evals, nutrition import, setup, deploy, rollback, status, logs, feedback
  test/        mirrors src/
```

**A workflow's folder.** Each folder under `src/workflows/` (except `core/`) holds one workflow and everything only it uses; a workflow with parts, such as training, has a subfolder for each. The files are named by their step, in the order a message goes through them:

| File | Its job |
| --- | --- |
| `index.ts` | What the folder registers: its plans, its ops, its commands, the router's parts it takes, and the replies that amend its tasks |
| `workflow.ts` | The fixed plan: its steps in order, and its name (`food@1`) |
| `context.ts` | What the reader gets: your current rows, numbered, code's hints and the chat (the food and weight readers keep it in `reader.ts`) |
| `prompts.ts` | The rules and goal the local model gets |
| `schema.ts` | The output the local model must return |
| `hints.ts` | What code reads in your words by itself: amounts, sets, distances |
| `reader.ts` | The read op (one local call) and the check op |
| `check.ts` | Code's check of each action the model read |
| `build.ts`, `writes.ts`, `act.ts` | The writes the checked actions make, through the effects |
| `reply.ts` | The reply, from code's templates |
| `answer.ts` | The answer step, when the reply asked you a question |

Files with no database and no model call (`schema`, `hints`, `check`, `build` and the like) are pure. They are the critical core the mutation check covers (`scripts/checks/checks.json`).

**What each file does**

- **intake/**
  - `take.ts`: the entry point for each message. It runs the binding rules, then starts the reading or a command's workflow.
  - `binding/rules.ts`, `binding/bound.ts`: the binding rules, in order: feedback, several, reply, command, read; and what they decided.
  - `router/reading.ts`: the reading workflow. The router's one local call splits a message into parts, and code acts on each part.
  - `router/prompts.ts`, `router/schema.ts`, `router/check.ts`: the router's rules, the output it returns, and code's check of it.
  - `router/input.ts`, `router/part.ts`: what a reading starts with, and how a part is said in the reply.
  - `questions/sweep.ts`: sends the questions no message carries yet.
- **workflows/**
  - `index.ts`: the list of workflows, in order. A new workflow is one line here.
- **workflows/core/**
  - `module.ts`: the contract a workflow's `index.ts` fills in (`WorkflowModule`), and the `Registry` the intake reads.
  - `registry.ts`: reads the list once and checks it: two kinds with one label, two workflows with one command, a workflow that takes the reading's own parts (answer, feedback), or an amendment to a kind no workflow has, each stop the build.
  - `index.ts`: builds the task kinds the runtime runs from the list, once the database is open.
  - `catalog.ts`: every workflow's ops, by name. Two ops with one name stop the build.
  - `deps.ts`: what the workflows share: the database, the gateway, the reply port.
  - `effects.ts`: every side effect of a step, recorded, so a step that runs again does nothing twice.
  - `reply.ts`: the reply op. The local model writes the reply, and code checks every number in it.
  - `text.ts`: fills the templates from config.json, and formats numbers.
  - `notes.ts`, `notes-rules.ts`: the notes while you wait, and when one is due.
- **workflows/weight/**
  - `workflow.ts`: `weight@2`: context, read, check, act, reply, and the answer step.
  - `workflow-v1.ts`: `weight@1`: stores the weight the reading found, then says it.
  - `reader.ts`, `prompts.ts`, `schema.ts`: the reader's ops, its rules, and its output.
  - `draft.ts`: code's first look at a message: a number with kg or lb, and the trend question.
  - `score.ts`: scores each weight by the words around it, before the model reads it.
  - `check.ts`, `day.ts`: code's check of each action, and of the words that name its day.
  - `writes.ts`: the writes and words shared by the act, reply and answer steps.
  - `choices.ts`, `answer.ts`: a question's buttons and what each answer does, and the answer step.
  - `kg.ts`: a weight in kilograms, with pounds converted.
  - `v1-ops.ts`, `trend-ops.ts`: the ops of `weight@1` (store, reply) and of the trend (compute, reply).
  - `trend.ts`, `trend-workflow.ts`: the weight trend (the average and the change), and its plan.
- **workflows/food/**
  - `workflow.ts`: `food@1`: context, read, check, match, act, reply, and the answer step.
  - `reader.ts`, `prompts.ts`, `schema.ts`: the context, read and check ops; the rules for reading and matching; the output.
  - `hints.ts`: the amounts code reads in your words.
  - `check.ts`: code's check of each action.
  - `match.ts`, `match-pick.ts`: the match op (the food-list candidates for each item), and its pure part (the search words, and which choice is kept).
  - `grams.ts`, `sum.ts`: the grams of each item, and the nutrients of the items and the meal, in code.
  - `build.ts`, `writes.ts`: the writes a message makes, and the act op that makes them.
  - `reply.ts`, `answer.ts`: the reply, and the answer step.
  - `nutrition/`: the food list. `build.ts` and `csv.ts` import the USDA download, `schema.ts` is nutrition.db's SQL, `search.ts` finds foods, and `rank.ts` ranks them, with your usual foods first.
- **workflows/training/**
  - `format.ts`, `median.ts`: shared by the log and the plan: the pace, speed and time texts, and the median.
  - **log/**, logging a workout:
    - `workflow.ts`: `training@1`: context, read, check, act, evaluate, reply, and the answer step.
    - `context.ts`, `reader.ts`, `prompts.ts`, `schema.ts`: the context op, the read and check ops, the rules, and the output.
    - `hints.ts`: what code reads in your words: exercises, sets, loads, sport, distance, time and heart rate.
    - `check.ts`, `entry.ts`: code's check of each action, and one checked training, with its sets or its distance and time.
    - `build.ts`, `act.ts`: the writes a message makes, and the act op that makes them.
    - `evaluate.ts`, `compare.ts`: how each logged training compares with the ones before it and with your goal.
    - `reply.ts`, `answer.ts`: the reply, and the answer step.
  - **plan/**, what a training plan needs:
    - `goal/`: `/profile goal` (`goal@1`). `workflow`, `reader`, `prompts`, `schema`, `check`, `act` and `answer` as above; `format.ts` is the goal's text and the weeks to go; `progress.ts` is a run against your goal.
    - `fields/`: `/profile fields` (`fields@1`), the fields Claude may see. `set.ts` is the list of fields and what your comment changes; `ask.ts` and `answer.ts` are its two steps, and `read.ts` is the one model call, which reads your comment.
    - `brief/`: the training brief. `brief.ts` builds it from your goal and trainings, `items.ts` gives each line its field, `week.ts` numbers the weeks, `fitness-trend.ts` is the efficiency of your runs, and `op.ts` is the op, which shows Claude only the fields you approved.
- **store/** holds all the SQL, one file per table group: `meals.ts` for food, `weights.ts`, `trainings.ts`, `goal.ts`, `brief-fields.ts`, `feedback.ts`, and the task tables.

**Adding a workflow.**

1. Make its folder, `src/workflows/<name>/`, with `workflow.ts` (its plan), its ops, and an `index.ts` that exports its `WorkflowModule`:
   - its plans, by name and version;
   - its ops;
   - its commands, each giving the task to start for a message;
   - the router's parts it takes, each giving the task to start for a part, or none when the part isn't its;
   - the labels whose replies start it again (its amendments).
2. Add it to the list in `src/workflows/index.ts`.
3. Add its route rule, its command and its texts to config.json.
4. If it has tables of its own: a store file, a migration, and an effect in `core/effects.ts` and `workflows/core/effects.ts`.

Nothing else changes. The registry checks the list when the service starts, and `test/workflows/core/module.test.ts` shows a whole workflow added as one entry.

**Workflows or ops**

- **An op** does one thing: read the food items in a message, match them in the nutrition database, sum a meal, build the training brief, push a workout, ask you a question, write a reply.
  - It declares its inputs and outputs, their labels, and which outputs may go back to Claude.
  - It never decides what runs next.
  - Ops are the catalog every plan is made of, Claude's included, and the plan checks look them up there (section 8).
- **A workflow** is a fixed plan of ops: which run, in what order, and when to ask you. It also declares what its context needs (section 5), how code reads its messages, and what its reply says.
- **The rule.** If it decides what happens next, it's a workflow. If it's one step that a workflow or a plan could call, it's an op. Anything two workflows need is an op.
- **Where they live.** A workflow's plan is `workflow.ts` in its folder under `src/workflows/`, and its ops sit next to it. An op two workflows need goes in `workflows/core/` or `core/`, such as the reply op and the op builder.
- A saved plan from the nightly run is a workflow made only of existing ops. One that needs a new op becomes a coding task (section 14).

## 19. Decisions to record as ADRs

1. **Packaging.** One pi package with one extension; nothing in pi is forked. A small host in the package loads the extension through pi's SDK, and launchd keeps the host running. No other extension is needed for that. The same extension loads in pi in your terminal.
2. **Claude through Claude Code, on your plan.** pi bills Claude subscription use as extra usage, so the service calls Claude only through Claude Code's SDK, with a monthly cap and a check on plan usage. You decided to run Claude Code headless this way. Anthropic's terms are worth a read before the repo goes public, since others will run it on their plans too.
3. **Local mode.** Claude is optional. When the cap or a plan limit is reached, extra usage goes past its limit (a setting; yours is 0), or Claude can't be reached, every flow runs on the local model, and replies are marked "(local)".
4. **One account, two folders.**
   - Coding on private-ai runs in a Claude Code configuration of its own, started with `pai-code`. Its sessions read and write only inside `~/AI_Work`. Your usual Claude Code settings are unchanged.
   - Your data sits next to it, in `~/PrivateAI`, which no coding session can read.
   - The service runs a built copy from `~/AI_Work/private-ai-live`, under its own sandbox, and writes in `~/AI_Work` only to the outbox.
   - Claude Code deploys, rolls back and pauses the service.
5. **One planning path.** The task is the unit of work, and the typed plan is the only planning path. Workflows are fixed plans.
6. **Context: one builder, with the usual compaction first.** Code builds each task's context from labelled memory, with one builder for every moment: a step's start, its resume, its compaction point, and each request. Milestone 1 uses the start and the resume, and sessions compact as usual, the local model's at about 61.5k tokens (ADR 31). The other two moments are wired behind a setting, so ranked memory, digests and rebuilding before every request are strategies of the same builder, measured against this baseline. A waiting task is a record, not an open session.
7. **Binding and reading.** (ADR 7, replaced in part by ADR 35)
   - Code shortcuts come first: button, reply-to (any message, yours or the bot's), command. No time windows.
   - A router reads everything else, with the last messages in view, and splits it into parts, each its own task. Each log workflow has a reader that returns actions from a short list, and code checks every action before it runs.
   - When unsure, it asks with the two likeliest readings, plus [Comment]. It never guesses.
   - Code writes the replies whose content it knows (ADR 33); the model writes the rest, and code checks every number in them.
8. **Placement.** Code decides placement. Claude steps see only public content and get no tools that touch the Mac.
9. **Rewrite.** Neutral typed placeholders, and questions with [Private] [Public] [Comment]. Repeated answers become rule proposals. Detectors stay log-only until the data supports blocking.
10. **Gateway.** One model gateway logs every call. Claude steps and the outbox fail closed.
11. **Model choice.** Model and effort come from a config table with caps, tuned from the logs and your ratings. Coding has its own table: each coding task is estimated first, and gets a model and effort within the caps.
12. **Nutrition.** Numbers come from USDA's generic food data (public domain), kept on the Mac. Later, your foods: a small table filled from it the first time you log each food. The model only reads the text.
13. **Training plans and activities.** A plan schema designed by Claude, or by the local model in local mode, from a training brief built on the Mac: the goal, race type, distances and paces, and your previous plans and how you did them, by week. Dates, heart rate, health notes and places stay private; your fitness trend goes only as improving, flat or declining. The fields Claude may see are a setting you approve. Code fits the plan on the Mac, and it is sent through your Garmin server after your approval. Activities are read through the server's read tools once it has them. Garmin's cloud is an accepted exception, like Telegram.
14. **Telegram.** Long polling, at-least-once, in order. Every message gets a reply quoting it, with the response. A note says what changed: a working task sends one every 10 minutes with its current step; a waiting task says so once, and after waiting for another task it says "Working on your task now". At night nothing repeats, and what waits for your answer goes on the morning list. Every question has its choices as buttons, plus [Comment].
15. **Queue.** Two lanes: local model steps one at a time, and Claude steps as many at once as a setting allows, one to start. In each: your messages first, then jobs, then background work. The nightly run has the Mac to itself, and a message that waits for it gets one note. One local queue serves the whole Mac, on localhost: the service, the nightly run, the evaluation runner and Claude Code's dev copy all wait in it.
16. **Storage.** One SQLite database (node:sqlite) in `~/PrivateAI/data` for memory, logs, task history, tool outputs and the call log, next to pi-durable's task file. Memory items are versioned. Private files use mode 0600.
17. **Task runtime.** pi-durable's tasks, behind a thin interface of ours, in their own SQLite file, pinned with pi. Chosen after a detailed review, over the earlier choice of our own runner. If the spike's check fails, or it later stops fitting, our own runner replaces it behind the same interface.
18. **Scheduled jobs.** A scheduler inside the service runs jobs as tasks that sleep until their time. A missed run happens once at the next wake.
19. **Nightly job.** You start the nightly run with `/night`, or it starts at 03:00. It has the Mac to itself, and the clock never stops it: at 07:00 you get its status, and you choose to continue or stop it. Nothing pings you at night: everything waiting for your answer is listed in the morning report. Every change needs your approval or denial, with an optional comment. Memory changes are small edits, shown with replays, which try up to 3 versions of a fix and propose the best. Proposals include bug fixes from the app log and new workflows for repeated requests. It analyzes the day's tasks one trace at a time, records findings without stopping, and groups them into problems, each improved by one loop. It uses only the local model: anything that would use Claude is saved as a Claude replay, with its estimate, for you to approve. After a crash it goes on from its checkpoint, analyzes the crash first, and skips a trace that crashes it twice. You can stop it at any time, with `/night stop` or [Stop].
20. **Your files and your Claude chat.** Your files with meal and activity statistics start the database: the local model maps their columns, you check the mapping, and code reads every row. Your Claude chat is not imported as logs: it is a dataset that a nightly-style run learns lessons, rules and better prompts from, and a private test set.
21. **Evaluation.** New sets, designed first; nothing from the old repo's sets. Each part is evaluated on its own: workflow or not, reading, follow-ups, privacy leaks, decomposition, nutrition and training plans. Then designs A, B, C and D, plus local mode, are compared on synthetic data. Leaks are counted per path, with an upper bound on the leak rate.
22. **Quality.** CI runs the typecheck, lint, tests, coverage and CRAP; mutation covers the critical core. Tests use fake models and temporary databases.
23. **Dependencies.** pi and Claude Code's SDK are pinned exactly, and updated through weekly PRs that pass CI.
24. **App log.** The service logs its own events and errors on the Mac, apart from the call log. The nightly job reads it and proposes fixes, in public wording you approve.
25. **Workflows and ops.** An op does one thing and declares its inputs, outputs and labels; it never decides what runs next. A workflow is a fixed plan of ops, with its questions, its reply and what its context needs. Claude's plans and saved plans are made of the same ops.
26. **The report page.** The nightly report is also a page on localhost, opened with `npm run report` from your own terminal. It is on a port that coding sessions can't reach, so they can't read it (U). A choice made there is the same answer as in Telegram.

## 20. Build order

**Milestone 1: you stop logging to Claude.** These are vertical slices. Each one is used on the Mac before the next starts.

| # | Slice | About |
|---|---|---|
| 0 | **Spike first** (the checks below). **Then the foundation:** repo, CI, fake-model test kit, the database, call log, app log, gateway with the caps, the two lanes and the one local queue for the Mac, the task runtime on pi-durable, Claude Code's configuration for private-ai with the folder rules and hook, the pi host and the service's sandbox, deploy, rollback, pause and status | 4 days |
| 1 | Telegram intake (offset, order, replies); reading messages, code first and checked by the local model, with questions when unsure and splitting; replies written by the local model, with the number check; weight end to end; notes while you wait | 2.5 days |
| 2 | Food from text: the USDA file, parse, match, sum, reply, corrections, "also a banana" | 2 days |
| 3 | Training log from text; evaluation against similar sessions and the goal | 1.5 days |
| 4 | Training plans: the training brief with your history, the rewrite with the fields Claude may see, Claude design and local design, fit, preview, approval with comments, push and schedule; evaluation against the plan | 2.5 days |
| 5 | General flow: rewrite, questions with comments, Claude plan, checks, the plan runner; the context builder for every moment, with the start and the resume on and the other two wired behind a setting; the compaction settings; waiting and resuming; local mode with the extra usage limit; `/stats` | 2.5 days |
| 6 | The scheduler; `/feedback` and the nightly job: `/night` and the 03:00 start, the 07:00 status with Continue and Stop, report, ratings, the analysis grouped into problems, recovery after a crash, the app log and bug fixes, proposals, approvals, deploys, coding transcripts; `/night stop` at any time; the report page on the Mac | 4 days |
| 7 | Coding: `pai-code` with the task estimate and the coding table; `/tasks` and `/feedback` | 1.5 days |
| 8 | **Can slip:** food photos. Compare 3 vision models on Nutrition5k images and your photos. | 1.5 days |
| 9 | The evaluation design (does not slip), then **can slip:** the first sets: workflow or not, reading, privacy leaks and decomposition | 2.5 days |
| 10 | **Can slip:** activities from Garmin: your server in `~/AI_Work/Garmin_ConnectIQ` on garminconnect 0.3.0 or later, its two read tools, and the service starting it from a release copy | 1 day |
| 11 | **Can slip:** starting from your files | 1.5 days |

That is 20.5 days before the parts that can slip, and 27 with all of them. Your last comments added two days: a day for the local queue for the whole Mac and the context builder for every moment, and a day for the report page on the Mac. They slip in table order: photos first, your files last. If the milestone runs long, three parts can move right after it, about 1.5 days together: the coding estimate, the bug-fix proposals, and the history in the training brief.

**Right after milestone 1,** in this order:

1. Replays for the nightly proposals, with up to 3 versions of each fix, and Claude replays as tasks for your approval.
2. The weekly review on Sunday night, with next week's trainings planned from your history.
3. Your foods.
4. Proposals for new workflows.
5. Learning from your Claude chat.
6. Whatever slipped.
7. The context experiment: ranked memory, digests and rebuilt mode, each against the baseline.
8. Designs B, C and D, then the comparison: the first study for the blog.

**Later:** the web for the local model, and more room in the Claude lane, with a plan's independent Claude steps running side by side.

**The spike's checks.** Each one passes or fails, and the result is recorded in an ADR.

1. **Plan.** A query through Claude Code's SDK works on your plan, and the SDK reports no extra usage in use.
2. **What is sent.** With our options, the request holds only our system prompt, our prompt and Claude Code's environment block (ADR 29): the step's empty folder in the temporary folder, whether it is a git repository, the platform, the shell and the OS version. No home folder, user name or machine name, and nothing from settings. This is checked with a canary value, through the logging proxy, which must work with plan login and log no login header.
3. **Folder rules and the configuration.** From a session started with `pai-code`:
   - reading a test file in `~/PrivateAI/data` fails every way: the Read tool, `cat`, `grep -r`, a Node script and a Python script;
   - so does reading a test file elsewhere in your home folder, outside `~/AI_Work`;
   - changing its own configuration or the hook script fails;
   - a coding session can reach the local queue's port on localhost, and can't reach the report page's port (U);
   - the hook runs, and `pai-code` sets the model and effort it chose;
   - it runs on your plan, and your usual `claude` still starts with its own settings.
4. **Tooling in the sandbox.**
   - `npm run check`, a mutation run, git, the dev copy and `npm run deploy` all work inside the sandbox, without prompts.
   - The dev copy reaches the local queue on localhost.
   - The tool folders they need outside `~/AI_Work` get listed, and only those are allowed back.
5. **The service's sandbox and launchd.**
   - The service can't write into `~/AI_Work`, except the outbox, or change its own profile.
   - It can serve the local queue and the report page on localhost, and start your Garmin server from its release copy.
   - launchd brings it back after a crash, and after a reboot once you log in.
   - It restarts on a new release.
6. **pi.** The extension loads both in a pi SDK host and in pi in the terminal. The logging hooks fire for ollama calls, and the `context` event can replace what a request sends. A per-model setting makes a local session compact at about 61.5k tokens (ADR 31).
7. **Memory.** Memory use with the text model and a vision model loaded.
8. **pi-durable**, on the Mac with Node's SQLite and under the service's sandbox:
   - a task sleeping until a time and a task waiting for an answer both survive `kill -9` and a restart;
   - the answer wakes the one, and the deadline the other;
   - a second answer to the same question is refused;
   - pi in your terminal reads the task file while the service writes it.

## 21. Open questions

None are open. You decided these on 2026-12-12:

1. **Claude Code headless.** The service runs Claude through Claude Code's SDK, on your plan (ADR 2).
2. **Raw Claude requests** are logged, through a local logging proxy (section 9).
3. **Your Garmin server** lives in `~/AI_Work/Garmin_ConnectIQ`, so Claude Code adds its read tools there (section 11).
4. **Heart rate stays private.** Claude gets your fitness trend only as improving, flat or declining (sections 7 and 11).

## 22. Risks

You accepted these on 2026-12-12.

- **Rewrite quality of the local model (gpt-oss:20b, about 3.6B active parameters (U)).** PAPILLON's 8B model leaked 7.5%, and Minions stopped working below 3B. Measure it in slice 5, and keep a larger rewrite model as an option.
- **Local-mode quality.** The same small model plans and designs alone when Claude is out. You get answers, but weaker ones; the ratings measure how much weaker.
- **Your plan's limits are shared.** The service and your coding use the same plan. The cap and the weekly share keep room for coding, and local mode keeps the service answering.
- **Claude Code may add context we don't control.** The spike checks what is sent, and the check runs again before each SDK update.
- **The read rules are an allow list inside your home folder,** the kind of sandbox that blocked the old repo's tests.
  - System folders stay readable, and the rules only cover your home folder.
  - The spike runs the full check inside them before any feature work, and allows back only the tool folders that fail.
- **Claude deploys without your review.** The checks gate each deploy, the service can't write where coding sessions read, every deploy is in the nightly report, and rollback is one command.
- **pi gaps.** There are fewer than before, since most local calls go to ollama directly. Still to test: the logging hooks with ollama. Several sessions in one process stay untested, since the local lane runs one step at a time.
- **Compaction by a small model.** pi's compaction asks the session's own model for the summary, and a model with about 3.6B active parameters (U) may drop details. The manifests show it. pi lets the extension write the summary with another model, such as a larger local one, and the experiment's built contexts are another way.
- **The separate Claude Code configuration covers only the sessions started with it.** A session started with plain `claude` has your usual settings. The one deny rule there covers its file tools, and its shell commands only if its sandbox is on.
- **Training details reach Claude.** Paces, distances and the race type, week by week, describe you as a runner, though not who you are. Dates, places, heart rate and health stay on the Mac, and the fields are a setting you can narrow.
- **Memory on 32 GB with vision.** One large model at a time; measure in slice 0 and slice 8.
- **Garmin access is unofficial.** Garmin's activity APIs are for business partners, so the server uses the same unofficial access as the libraries in the research. A change on Garmin's side can break it, as one broke garth's logins. Training then falls back to what you write. A server on garminconnect older than 0.3.0 loses its login when its saved token expires, so the upgrade comes first.
- **Reading your files and your chat.** A file's columns can be mapped wrong: you check the mapping and the first rows before anything is stored, and rows code can't read are listed, never guessed. Months of chat read by a small model will hold mistakes too, so everything learned from it comes to you as proposals.
- **Replays cost time at night.** Local replays are free but slow, and up to 3 versions of a fix multiply that. Claude replays run only when you approve them.
- **Node's SQLite is marked experimental on Node 22.** Its API is small, and the tests cover the store.
- **pi-durable is experimental.**
  - Its API changes without notice, and its storage migrations can't be undone.
  - It is pinned, it is used only through our interface, and that interface's tests run on every update. Each deploy copies the task file first.
  - If it stops fitting, our own runner replaces it behind the same interface.
- **The local queue lives in the service.** While the service is down or restarting, other local model calls on the Mac wait and retry.
- **The report page shows private data on localhost.** Only the sandbox's port rule keeps coding sessions out, and the page listens only on localhost. If the sandbox can't block one localhost port and allow another, the page needs another answer before it is built (U, checked on the Mac).
- **Scope.** About 20.5 days before the parts that can slip, a little over four weeks of work days, and 27 with all of them. The slip order is set in section 20, with 1.5 days that can move after milestone 1.
- **Telegram.** Bot chats are not end-to-end encrypted, so Telegram's servers see the messages. This is the accepted exception.
- **Upstream changes.** pi and Claude Code both release often. Pinned versions, CI on every update and the canary check guard against surprises.
