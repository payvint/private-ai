# Glossary

The words the docs, tickets and code use. One short entry each. "You" is the owner of the Mac, the phone and the data.

**Ask.** A step that asks you a question, with its choices as buttons plus [Comment]. The task sleeps until your answer arrives.

**Binding.** Deciding which task a message belongs to. Code takes these shortcuts, in order: a button press, a reply to a question's message, a reply to any other message of a task, a command. Anything else goes to the router. There are no time windows. See ADR 35.

**Call log.** One record per model call, local or Claude: the exact request, the response, tokens, cost, the manifest, the labels and the gateway's decision. In the private database. See ADR 10.

**App log.** The service's own events and errors, apart from the call log, as daily files on the Mac. See ADR 24.

**Claude lane.** The lane for Claude steps. They wait on the network, so as many run at once as a setting allows, one to start.

**Claude replay.** A replay that needs Claude, such as testing a change to what is sent to Claude. The nightly run saves it with its estimate, and it runs only if you approve it.

**Claude step.** A step that runs on Claude, through Claude Code's SDK. It sees only public content and gets no tools that touch the Mac.

**Coding task.** A change to the code, in public wording. It comes from you (`pai-code task <goal>`) or from an approved nightly proposal, through the outbox. Only you start it, in Claude Code.

**Comment.** The [Comment] button on every question, for an answer that is neither choice. A plain reply to the question works the same way.

**Compaction.** When a session grows past its budget, the older turns are summed up and the recent ones kept. The local model's sessions compact at about 61.5k tokens: its window is 65,536, with 4,000 kept in reserve (ADR 31).

**Context builder.** The code that builds what a model is sent, from the task's state and a moment. See ADR 6.

**Dev copy.** private-ai run from the repo, with synthetic data in `.dev/` and a test bot. Claude can run and debug it inside the sandbox.

**Finding.** What the nightly analysis records about one trace: what went wrong and why, with a kind, the workflow, the step and the item involved.

**Gateway.** The model gateway: the only path to any model. It checks labels for Claude and the outbox, keeps the caps, switches to local mode and writes the call log. It fails closed.

**Label.** The privacy mark every piece of content carries: private or public. Only public content can reach Claude or the outbox.

**Lane.** One of the two queues for model steps: the local lane and the Claude lane. See ADR 15.

**Lesson.** A small piece of memory for a workflow, with an ID, versions and counters. The nightly run proposes edits to lessons.

**Local lane.** The lane for local model steps. They run one at a time.

**Local mode.** When Claude is unavailable, every step runs on the local model, and replies end with "(local)". See ADR 3.

**Local queue.** The one queue for the local model, for the whole Mac, served by the service on localhost. Everything that uses the local model waits in it.

**Local step.** A step that runs on the Mac, on a local model or in code. Any step with a private input is a local step.

**Manifest.** The record of one built context: the IDs, versions, labels and token counts of its items. With it, any past context can be rebuilt.

**Moment.** When the context builder runs: a step's **start**, its **resume**, its **compaction** point, or **each request** to a model. Milestone 1 uses the start and the resume.

**Morning report.** The nightly run's report in Telegram, at 08:00 by default, starting with everything waiting for your answer.

**Nightly run.** The run of the nightly job: collect, count, analyze trace by trace, group into problems, propose. Started by `/night` or at 03:00. It has the Mac to itself. See ADR 19.

**Note.** A short message while you wait, saying what changed: every 10 minutes while a task works, or once when it has waited 5 seconds in its lane. Reactions on your message (👌 started, 👍 done, 👎 failed) are not notes. See ADR 32.

**Op.** One thing a step does, such as reading the food items in a message or pushing a workout. It declares its inputs, outputs and labels, and never decides what runs next. See ADR 25.

**Outbox.** The folder in `~/AI_Work` where the service writes its status and the coding tasks you approved. The only place there it writes, through the gateway's check.

**Placeholder.** A neutral stand-in for a private detail in a rewritten request, such as `$H1`, with a generic type only: date, number, place, person, document or text. The map to the real value stays on the Mac.

**Plan.** A typed list of steps, in JSON, each with where it runs, its op or instruction, and its inputs. A workflow brings a fixed plan; other requests get one from Claude. See ADR 5.

**Plan checks.** Code that checks every plan: the ops exist, placement, model caps and step limits.

**Problem.** Findings of the same kind, step and item, grouped by code across traces. Each problem gets one proposal.

**Proposal.** A change the nightly run suggests for one problem, with [Approve] [Deny] [Comment]: a code change, a new workflow, a memory edit, a reading rule, a privacy rule, or a change to what is sent to Claude.

**Public writer.** The code that writes to the outbox, with the same label check as anything bound for Claude.

**Reader.** The local call that reads one log workflow's part of a message, such as weight. It returns actions from that workflow's short list, and code checks each one before it runs. See ADR 35.

**Reading.** Working out what a message means. The router splits the message into parts, each workflow's reader reads its part, and code checks what it read. See ADR 35.

**Release.** A built copy of the repo in `~/AI_Work/private-ai-live/releases/<version>/`. `current` points at the live one, and a rollback points it back at the previous one.

**Replay.** Running a past step again from its manifest with one item changed, to see whether a fix helps. Anything that would write is recorded instead of done.

**Report page.** The nightly report as a page on localhost, opened with `npm run report`, on a port that coding sessions can't reach. See ADR 26.

**Rewrite.** The local step that turns a request into its public version, with placeholders, and lists the details it is unsure about. See ADR 9.

**Router.** The local call that splits a message into parts, each with its own words and a workflow from a fixed list, with the last messages of the chat in view. When unsure, it asks. See ADR 35.

**Service.** pi hosting the private-ai extension, kept running by launchd, under its own macOS sandbox. It runs the live release.

**Signal.** How pi-durable wakes a sleeping task, such as with your answer. A second answer to the same question is refused.

**Spike.** The first checks on the Mac, before any feature work, recorded in ADR 27.

**Step.** One piece of a plan: a model call, a session, or code. It has a short label for notes, such as "fitting the plan".

**Task.** The unit of work. Every request becomes a task, which runs a plan step by step and survives crashes and restarts.

**Trace.** One task as the nightly analysis sees it: its steps and calls, your feedback and corrections, and its errors in the app log.

**Training brief.** What code gathers on the Mac for a training plan: your goal, the race type, distances and paces, and your previous plans and how you did, by week. Only the fields you approved reach Claude.

**Workflow.** A fixed plan of ops in code, with its questions, its reply and what its context needs, such as weight, food or training. See ADR 25.
