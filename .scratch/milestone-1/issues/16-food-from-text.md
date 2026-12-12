# Food from text

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 14, 15
**Slice:** 2 · **About:** 1.25 days · **Mac:** at the end
**Docs:** architecture sections 4 (Binding, rule 4), 11 (Food, typed) and 18 (Workflows or ops); ADRs 12 and 25

## Why

Food is what you log most. The model only reads the text; the numbers come from the database and code.

## What

- The food workflow, a fixed plan of ops, each declaring its inputs, outputs and labels:
  1. read the items, amounts and cooking state: the local model, through ollama's JSON schema mode, with the food names code found as hints;
  2. match each item in the nutrition database: the top 5 by full-text search, and the model chooses;
  3. grams from the database's portions, or a small default table;
  4. sum the meal, with a range, and store it;
  5. reply: "This meal: about 650 kcal (600–720), 55 g protein. Today: 1,480 kcal, 112 g protein.", with the grams per item.
- **Corrections:** a reply such as "the rice was 200 g" changes the meal, and your corrections become your defaults.
- **"Also a banana":** within 10 minutes of a meal, without a reply, it joins that meal (binding rule 4).
- `/food` is the optional shortcut.

## Done when

- Tests with the fake model and the synthetic database: reading, matching, the grams, the sums and their ranges; a correction and the default it leaves; "also a banana".
- **Slice 2 is used on the Mac:** you log your meals by text for a day.
