# private-ai: product brief (v11, approved 2026-12-12)

Approved on 2026-12-12: v4 of 2026-12-11, plus your answers on the architecture drafts since.

**In one line:** a personal assistant you talk to from your phone. It runs on your Mac, keeps your personal data there, and uses Claude only for work that needs none of that data.

**Why:** your research question. How can an ordinary person use AI privately and effectively, on ordinary hardware, without a data center at home? It's an open-source pi extension, `private-ai` on GitHub, with a demo, a blog series and maybe a paper.

## Research questions

1. **Where should each step run?** The long-term goal is the best mix of Mac steps and Claude steps for each kind of task, with no leaks.
2. **How do you build the right context for each task?**
   - In milestone 1, code builds each task's context, and inside the task the session compacts as usual. That is the baseline.
   - The builder is made for every moment of a task: a step's start, its resume, its compaction point, and each model request. Milestone 1 uses the first two, and the other two are ready behind a setting.
   - Code builds the context, not a model, so building it needs no large context window.
   - The experiment then uses the builder inside the task too: only the most relevant lessons and past tasks, digests in place of long tool outputs, and a context rebuilt before every model request, without repeated or unneeded parts. Each part is measured against compaction as usual.
3. **Does this design beat the alternatives?** The comparison is against:
   - a chat on the local model that calls Claude as a tool for planning and coding;
   - a Claude chat that calls the local model for private work. Your request reaches Claude as written, so it leaks whatever private details it holds, and the comparison reports how much;
   - everything in Claude, as you work today.

## Who it's for

You first. Then your family, on a family server with users and permissions. Then anyone who worries about their data.

## Rules

1. **Personal data never reaches a data center,** whether Anthropic's or any other provider's. That covers documents, health, finance, food photos, family and friends. There are two accepted exceptions for now:
   - Telegram, as the phone link. Your own end-to-end encrypted app may replace it later.
   - Garmin, because your watch syncs through Garmin's cloud. Workouts sent to the watch, and activities read from it, pass through it, as they do today.
2. **Each step runs where it fits.** Steps on the Mac are private, cheap and slow; steps on Claude are public, fast and expensive.
   - Claude gets the public work: research, finding the right website, working out what data it needs and how to prepare and send it, planning, and writing code.
   - Anything that touches your real data runs on the Mac.
   - Each Claude step names its model (Haiku, Sonnet or Opus) and its thinking level, so it uses no more than the step needs.
   - Claude is optional. When your plan's limit, the monthly cap or your extra usage limit is reached, everything runs on the local model, so you still get answers. The extra usage limit is a setting in dollars a month, and yours is 0.
3. **When it's unsure what is private, it asks you,** with buttons for private and public, plus a comment button for anything else, such as "street public, house number private". After a comment, it checks it understood. A weaker local answer beats a leak. The local model may suggest handing part of the work to Claude.
4. **Code is public, so there the rule is cost.** Long jobs like tests, CRAP and mutation testing run on the Mac or in CI, never through Claude, which reads only the results.
   - Coding happens in Claude Code, in a configuration of its own for private-ai, started with `pai-code`. Your usual Claude Code keeps its own settings.
   - It works inside your `~/AI_Work` folder. There Claude may change code, run any test, and deploy and control the service, but it can't read anything outside that folder. Your data sits next to it, in `~/PrivateAI`.
   - The service runs a copy made at each deploy, so a half-finished change never reaches it, and a rollback is one command.
   - Each coding task is estimated first, and gets the model and thinking level it needs, within a cap. You confirm the choice.
5. **Commands are welcome for now.** They make behaviour testable. Automation comes later, based on what gets recorded.

## How a request runs

- **It runs all the time on your Mac,** so Telegram messages and scheduled jobs are handled while you're away. It starts when you log in and comes back by itself after a crash; after a restart, it starts once you log in again. It's one pi extension, and macOS keeps it running, so no other extension is needed.
- **Nothing is lost while the Mac is away.** The Mac is off or offline for less than a day at a time, and Telegram keeps unread messages for 24 hours, so they wait there and the Mac works through them in order when it's back.
- **Every message gets a reply quoting it,** and the reply is the response itself: what was stored for a weight, such as "Got it: 70.2 kg today", the numbers for food, the evaluation for training, the answer for anything else. Code writes the reply when it knows all of it, such as a weight's "Got it: 70.2 kg today" (ADR 33). The local model writes the rest, and code checks that every number in it is one that code read or computed.
- **Reactions:** the bot reacts on your message: 👌 when it starts, 👍 when it is done, 👎 when it failed (ADR 32).
- **A task that works longer than 10 minutes** sends a progress note every 10 minutes, as a reply to your message, with its current step: researching, planning, testing, and so on.
- **A task that has to wait says so once,** after 5 seconds, instead of every 10 minutes. That covers waiting for another task, for your answer, or for your watch to upload a workout to Garmin Connect. When a task blocked by another one goes on, it says "Working on your task now", then replies. If you see neither a reply nor a note after 10 minutes, the Mac is away, and your message waits in Telegram.
- **At night:**
  - You start the nightly run with `/night` when you go to sleep. If you forget, it starts at 03:00.
  - It has the Mac to itself. A message you send meanwhile gets one note that it's blocked, then "Working on your task now" when the run ends, then the reply.
  - Nothing repeats at night. Anything waiting for your approval or answer is listed in the morning report, and you go through it there.
  - At 07:00 you get the run's status. If it isn't done, you see what it has done and what's left, and you choose to continue or stop it, or comment.
  - You can stop it at any time, not only at 07:00: `/night stop`, or [Stop] wherever it shows its progress. What's left moves to the next night.
  - If it crashes, it restarts by itself, looks at the crash first, skips a task that crashes it twice, and goes on.
- **Every question it asks** shows its choices as buttons, plus a comment button, so you can always answer in your own words.
- **Every request is a task:**
  - It starts from a context that code builds for it: the instructions, the history and memory it needs, and handles to the data it may use. Private data reaches only the steps on the Mac.
  - Inside the task, the work loop is a normal session, as in pi or Claude Code. Models are trained on that, and it is proven for coding.
  - When a session grows, it compacts as usual: the older turns are summed up and the recent ones kept. The local model's sessions compact at about 61.5 thousand tokens: its window is 65,536, and 4,000 stay in reserve (ADR 31).
  - When the task ends, its result and what was learned are saved and the session closes. The next task builds its own context.
  - Tasks are durable. A task waits for a time or for your answer without holding anything, and goes on where it stopped after a crash or a restart. They run on pi-durable, pi's own runtime for this, behind a thin interface of ours.
  - **Follow-ups:** replying to your earlier message, or to the bot's reply, always adds to that task. Without a reply, a router reads the message with the last messages in view ("also a banana" right after a meal), and anything unclear is asked (ADR 35).
  - **Two lanes.** Local model steps run one at a time. Claude steps wait on the network, not on the Mac, so they run in a lane of their own; how many run at once is a setting, one to start. In each lane, your messages come first, then scheduled jobs, then background work.
  - **One local queue for the whole Mac.** You have one local model, so everything that uses it waits in one queue: the service, the nightly run, and Claude Code's dev copy, which comes last. Tests use a fake model, so checks and deploys never wait for it.
- **Logs** stay on the Mac. You write them as plain text. A router reads each message with the last messages in view and splits it into parts. Each log's reader reads its part, and code checks every action before it runs. For example, "is it possible to buy tuna with 90 kg of weight for my birthday" is a question, not a weight. Commands are optional shortcuts. When it isn't sure whether a message is a log or a request, it asks. A message can also be both, and then it is split in two.
  - **Food,** typed or as a photo read by a local vision model: the reply gives this meal's calories and protein, and today's totals. The numbers come from USDA's food data, kept on the Mac, since searching USDA online would tell it what you eat. Later, a small table of your own foods fills up from it as you log them.
  - **Weight:** "Got it: 70.2 kg today", with trends on request.
  - **Training:** the reply evaluates the session, says whether you're on plan for your goal, and compares it with similar past sessions. When you say you've finished, it pulls the activity from Garmin (heart rate, laps, sets, each workout step) and adds what you said about how it felt. Until your Garmin server can read activities, it works from what you write.
- **Training plans:**
  - Code builds a training brief on the Mac: your goal, your current and previous plans, and how you did, week by week.
  - Claude designs the plan, or its next week, from that brief: which exercises, the distances and paces, and exactly how to do each one.
  - Claude may see the goal, the race type, distances, paces and your history by week. It never sees dates, heart-rate values, health notes or places; your fitness trend reaches it only as improving, flat or declining, worked out on the Mac. What it may see is a setting you approve.
  - The plan is fitted on the Mac to your dates, heart-rate zones and training days, sent to your watch through your Garmin MCP server, and compared with what you do.
- **Scheduled jobs:** the nightly review, which you start with `/night` or which starts at 03:00. Right after milestone 1, a weekly review on Sunday night: the week's nutrition and training, and next week's trainings, planned by Claude from the training brief, for your approval, then sent to your watch. More automations later: when you ask for the same thing at the same time each week, the nightly review proposes a job for it.
- **Your history:**
  - Your files with meal and activity statistics start the database. You put them in a folder on the Mac, the local model maps their columns, you check the mapping and the first rows, and code reads every row.
  - Your Claude chat, from claude.ai's data export, is a dataset, not logs to import. After milestone 1, a run like the nightly one learns from it on the Mac: lessons and facts, reading rules, better instructions, new workflows, and the training plans Claude designed there, each for your approval. Your messages, with the readings you confirm, become a private test set.
- **Everything else follows four steps:**
  1. The local model rewrites the request without its private details: no names, dates, numbers, documents or logins.
  2. Claude plans it as steps, each marked public or private.
  3. Public steps run on Claude, and private steps run on the Mac.
  4. Results stay on the Mac.
- **Later:**
  - an estimate of how complex a request is, so simple requests stay entirely local;
  - a fine-tuned local model that takes over more of the planning;
  - parallel coding, where one coding task is split between Claude and the local model;
  - the web for the local model, when Claude isn't available or when Claude's plan gives a local step the web. A search engine is a data center too, so each search query is checked like anything sent to Claude;
  - more Claude steps at once, so a plan's independent steps run side by side.

## Memory

Everything private lives on the Mac, in `~/PrivateAI`, in SQLite: one database for your logs, memory, tool outputs and the call log, and one file for the tasks still running. A change is saved whole or not at all, so a crash never leaves half of one. Queries and searches take milliseconds, and each night both files are backed up. The service also keeps an app log of its own errors, crashes and slow steps, on the Mac, for 30 days.

## Where you talk to it

Telegram on the phone, every day, and Claude Code in the terminal on the Mac, started with `pai-code`, for deep coding sessions. The Mac is usually on; when it's off or offline, for less than a day, your messages wait for it.

## Models and tools (M1 Pro, 32 GB)

- A fast local text model: gpt-oss:20b today (ADR 30), open to experiments.
- A local vision model for food photos, and later scans. It'll be chosen by testing candidates that fit in 32 GB; a photo may take 1 to 5 minutes.
- Claude: Haiku, Sonnet or Opus, with an effort (thinking) level set per step. It runs through Claude Code on your plan, because Claude through pi would bill extra usage. A monthly cap leaves room for your own coding, and `/stats` shows the cap, your plan's 5-hour and weekly use, and extra usage against its limit.
- Laya is out of milestone 1 (ADR 34). The router's logged decisions are the data to train it later (ADR 35).
- Your Garmin MCP server, in `~/AI_Work/Garmin_ConnectIQ`: it puts plans on the watch (push, schedule, list, delete). With two read tools, which Claude Code can add there, it also pulls your activities. Its Garmin login stays outside `~/AI_Work`.

## Feedback

Every model call, to the local models and to Claude, is logged on the Mac with its task and step, including the raw request sent to Claude, so you can see how each task was split. `/feedback <what was wrong>` records your comment together with what the agent did.

Each night, using only the local model, it goes through the day's tasks one by one and records what went wrong, without stopping to fix it. Then it groups the same problem across tasks, so one fix can improve several. It produces a report and proposals that you approve or deny one by one, with an optional comment:

- fixes for the bugs it finds in the app log, and other code changes, which become coding tasks that you start in Claude Code when you choose;
- new workflows, for requests you make again and again;
- small edits to lessons and facts, rules for reading messages and for privacy, and changes to what is sent to Claude.

Right after milestone 1, a change is tried before you see it. The local model writes up to 3 versions of it, each is replayed on the tasks that had the problem, and the best one is proposed, with whether other tasks change too. Anything that needs Claude, such as replaying a change to what Claude is sent, waits with its estimated share of your weekly plan, and runs only if you approve it: each one, some, or all.

You go through the report in Telegram, or on your Mac, on a page in your browser with every problem, the tasks behind it and the proposed fix. Only you can open that page, and a choice made there counts as in Telegram.

The report shows how each task was split and where each step ran, so you can say whether it was good and what the best way would have been. Nothing changes without your approval.

## Quality

Tests, CRAP and mutation testing keep the code the AI writes readable and maintainable. They run on the Mac and in CI (GitHub Actions is free for public repositories on its standard runners); Claude reads only the results.

## Evidence (for the writing)

- **Does it work?** Success per workflow, measured from your use and your feedback.
- **Does each part work?** Each part is evaluated on its own: whether a message is for a workflow, and which, including messages that only look like logs, such as the tuna question; reading; follow-ups; privacy leaks; how requests are split into steps; nutrition; training plans.
- **Does it leak?** Every model call is logged from day one, so everything sent to Claude can be checked, and a set of tricky test prompts measures how often private data slips through. Automatic checks come once there's logged data to design them from. A fixed list of private values is too blunt: an address can be private (your home) or public (your barbershop's).
- **Does it place steps well?** Your ratings of real tasks in the nightly review, and a set of mixed tasks scored on whether each step ran in the right place.
- **What does it cost?** Claude usage and time per workflow.
- **The test sets are new.** Nothing comes from the old repo's sets. They're designed first, for your review, then written.
- **The comparison (research question 3)** runs the same tasks, with synthetic personal data, on four setups:
  - this design;
  - the local chat with Claude as a tool;
  - a Claude chat with the local model as a tool for private work;
  - everything in Claude, which is how you work today and the best case for speed and quality.

  They're scored on speed, cost, accuracy and leaks. Leaks are counted per path, so the leaks in the Claude chat's requests show on their own. All setups share the same tools and data, so only the way the work is organised differs.

## Milestone 1: you stop logging to Claude

About 20.5 days of work before the parts that can slip, a little over four weeks of work days (architecture, section 20).

- Food (typed), weight and training are logged through Telegram and kept on the Mac, with the replies described above.
- Training plans are designed by Claude from your training brief, fitted to you on the Mac, sent to your watch, and compared with what you did.
- Messages sent while the Mac was off are processed when it's back.
- Every request runs as a task with a context built by code, and a task that takes long sends progress notes.
- You code on it with `pai-code`, Claude Code in a configuration of its own, which can deploy the service but can't read your data, and it improves itself from the feedback tasks.
- When Claude's limits are reached, every message still gets an answer from the local model, and `/stats` shows where the limits stand.
- `/feedback` and the nightly report work, as the first scheduled job, started by `/night` or at 03:00. The report proposes fixes for the errors in the app log. You can stop the run at any time, and go through the report in Telegram or on a page on the Mac.
- Every model call, local and Claude, is logged, and the nightly report shows how each task was split, for you to rate.
- **Last, and first to slip, in this order:** food photos; the evaluation design and first sets; activities from Garmin; starting from your files.

**After milestone 1,** in this order: the replays, the weekly review, your foods, proposals for new workflows, learning from your Claude chat, whatever slipped, the context experiment, then the comparison, as the first study for the blog.

## Later

Documents, ideas and brainstorming, coding from the phone, parallel coding, automatic leak checks, the complexity estimate, automations you ask for in a message, the web for the local model, more Claude steps at once, the family server, your own phone app, and working without commands.
