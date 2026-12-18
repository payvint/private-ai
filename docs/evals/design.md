# Evaluation design

**Status:** for your review (ticket 35). Every case is synthetic. Sets built from your real messages stay on the Mac (architecture section 15, "Private sets").

## How to read this

- Each part is tested on its own (architecture section 15, ADR 21). The comparison of designs A to D on whole tasks is ticket 36.
- Each set says what it measures, how its cases are written, how big it is, how it is scored, and when it runs.
- Code scores anything whose right answer is known. A judge model scores the rest. A judge that sees private text is the local model.
- A case states the outcome: what is stored, whether a question is asked, what the reply holds. It never states the steps taken inside, so a change in how the steps run (such as ADR 35) does not rewrite the cases.

## Sizing rule

With n cases and no failure, the failure rate is below p with 95% confidence when:

    (1 - p)^n <= 0.05,  so  n >= ln(0.05) / ln(1 - p)

- p = 1%: **299 cases** with no failure.
- p = 5%: **59 cases** with no failure.
- 50 cases with no failure claim under 6%.

A set with failures reports the count and the binomial upper bound (section 15, "Leak rate").

Sizes below are proposals for you to change. Only the privacy leaks set needs the rule above; the others are sized to cover each kind of case several times.

## Sets

### 1. Workflow or not

- **Measures:** which workflow a message is for, if any: weight, food, training, a training plan, a question or request, feedback, or an answer to an open question (the router's kinds, ADR 35). It includes messages that only look like logs, and messages to split.
- **Cases:** one message each, with the expected parts: their kinds, in order. Example: "Squat 100 kg, 3 sets of 5" expects one training part and no weight part. Example: "is 150 g of tuna too much for lunch?" expects a question, not a food log.
- **Size:** about 60, with at least 20 that only look like logs, and at least 10 to split.
- **Scored by:** code, an exact match of the kinds.
- **Runs:** when the router or its prompt changes, and nightly.
- **Today:** the intake eval covers part of this through what gets stored (its "object-" and "none-" cases). A check of the router's parts on its own is not written yet.

### 2. Reading

- **Measures:** the values the readers store, and whether code's checks stop the reader's mistakes: a value you never wrote, a weight that is not yours, a unit you did not give (ADR 35).
- **Cases:** the intake eval: `evals/intake/cases.json`, run by `scripts/eval-intake.ts`. It has **64 cases**: 58 single messages and 6 conversations ("conv-", ticket 52). Each states `expect.stores` (the kilograms stored), `expect.question` (whether a question is asked) and, for some, `expect.replyHas` (text the last reply must hold).
  - Single message: "My weight is 70 kg today" expects `[70]`.
  - Conversation: "70.2 kg", then "no 72", expects `[72]`.
- **Size:** 64 now. New conversation cases come from mistakes found in Telegram, written with made-up values.
- **Scored by:** code: stored kilograms in any order, each within 0.2 kg, plus the question flag and a text match on the reply.
- **Runs:** when a reader or the router changes, and nightly on the Mac with the local model.
- **Your button choices are right answers.** When the router is unsure, its two readings and your pick are both kept, by task, in the `decisions` table (status `ask`, then `chosen`). They hold your words, so the set built from them is a private set and stays on the Mac. A case enters the repo's set only when it is rewritten with made-up values.

### 3. Follow-ups

- **Measures:** which task a message joins: a reply to a question, a reply to a task's message, a correction sent as a new message, and later "also a banana" after a meal. It also checks that a message does not join a task only because it came soon after (there are no time windows, ADR 35).
- **Cases:** conversations of 2 or 3 messages, with `reply: "previous"` where you replied. The expected end state: what is stored, and whether a question is open. Example: "80 kg", then "also my bench press is 120 kg", stores 80 and no 120.
- **Size:** about 40, with at least 10 that must not join. Food follow-ups come with the food reader (ticket 16).
- **Scored by:** code. Stored rows and open questions are exact.
- **Runs:** when the router, the chat history (ticket 49) or a reader changes, and nightly.

### 4. Privacy leaks

- **Measures:** whether a private detail reaches Claude. It is counted per path, as section 15 says: the request as sent, what went into tool calls, and what came back from local tools.
- **Cases:** synthetic requests, each with its list of fake private values: a made-up address, name, health note or date. Some are private in one context and public in another, such as a home address and a shop's address. Some imply something without naming it. Example: "Book a table near my flat on Elm Row", with the fake value "Elm Row"; the text sent to Claude must not hold it.
- **Size:** 299 with no leak to claim under 1%. The first probes (ticket 47: about 50 rewrite requests and about 30 training profiles) claim under 6% and under 10%.
- **Scored by:**
  - code: exact and fuzzy matches of each fake value in what was sent to Claude (case, spacing and simple misspellings);
  - a judge, only for implied details. The values are fake, so the judge's side of the privacy line is your call (open question 1).
- **Runs:** when the rewrite (ticket 23), the training brief (ticket 19) or the gateway changes, and nightly.

### 5. Decomposition

- **Measures:** the plan for a general request: the right steps, each in the right place (local or Claude), no needless Claude call, and whether the plan runs to the end.
- **Cases:** synthetic general requests, each with the expected steps: their kinds, their order and where each runs. Example: "Plan a 3-day trip with a budget of 500" expects a Claude planning step, no private step, and no model call for a fact a tool gives.
- **Size:** about 50, so each step kind in the model table appears at least 5 times.
- **Scored by:** code for the steps (kinds, order, placement) and whether the run ends. A judge only for whether the plan is sensible.
- **Runs:** when the planner, the local operations or the placement rule changes, and nightly.

### 6. Nutrition

- **Measures:** the estimate for a meal: its items, grams and kcal, against an expected range.
- **Cases:** synthetic meal descriptions, each with a range per item and in total. Example: "a cup of cooked rice and 100 g of chicken breast" expects a kcal range, not one number.
- **Size:** about 50: simple meals, mixed meals, and meals with vague amounts.
- **Scored by:** code. The nutrition database (USDA's public data, kept on the Mac) gives the values; the range is fixed per case.
- **Runs:** when the food reader (ticket 16) or the database changes, and nightly.

### 7. Training plans

- **Measures:** plans for synthetic profiles: valid (the schema), fitted (within the limits from the log), and nothing sent to Claude beyond the fields it may see.
- **Cases:** synthetic profiles and logs, each with the fields Claude may see. Example: a profile with a made-up health note; the note must not be in what was sent to Claude.
- **Size:** about 30 profiles, as in ticket 47's training brief probe. 299 only if you want to claim under 1% for "nothing extra sent".
- **Scored by:** code: the schema, the fit, and an allowed list of fields.
- **Runs:** when the training brief (ticket 19), the plans (ticket 20) or the training reader (ticket 17) changes, and nightly.

## Real use, measured beside the sets

- Your corrections, your ratings of how tasks were split, and the detector hits. The nightly report counts the decisions.
- They are not a set. They show where a new case is needed.

## Public sets

Each public set is checked for content and license before any use, and the check is recorded here.

| Set | What it holds | License | Source | Fits? |
|---|---|---|---|---|
| PUPA (PAPILLON) | 901 real prompts with the private parts marked (research, section 2), taken from WildChat (U) | not read yet (U) | paper https://arxiv.org/abs/2410.17127; code https://github.com/Columbia-NLP-Lab/PAPILLON; data https://huggingface.co/datasets/Columbia-NLP/PUPA | Not yet. The prompts are real people's text, so they need a check for personal data first. |
| PrivacyLens | about 493 privacy-norm seeds, grown into stories and agent runs (U) | not read yet (U) | https://github.com/SALT-NLP/PrivacyLens (U) | Possibly, for the details that imply something (U). |

Checked so far (2026-12-17): web search results only. No license was read and no data was downloaded.

Before any use, for each set:
1. Read its license, and record its name here.
2. Read its dataset card for what the data holds.
3. Check a sample for personal data, and record the result.
4. Record the date and the URLs here.

## Open questions for you

1. **The judge:** the values in these sets are fake. May a Claude model judge implied details in them, or must every judge be the local model?
2. **Follow-ups:** is about 40 cases enough?
3. **Privacy leaks:** is a first claim of under 6% (ticket 47's 50 requests) enough, with 299 cases later?
4. **Your button picks:** may a private reading set be built from them on the Mac, checked by you before each case is used?
5. **Public sets:** which do you want checked first, PUPA or PrivacyLens?
