# ADR 12: Nutrition from USDA's data, kept on the Mac

**Status:** accepted, 2026-12-12
**From:** architecture, section 11 (Food, The nutrition database); research, section 4

## Context

- Food replies need calories and protein you can trust.
- A search on USDA's own service would tell it what you eat.
- The old repo's local model produced a usable plan only 3 times in 30, so models shouldn't do the numbers.

## Decision

- Numbers come from USDA's generic food data (public domain): Foundation Foods, SR Legacy and FNDDS, about 13,000 foods, kept on the Mac in its own file. The 2.9 GB set of branded products is skipped.
- The local model only reads the text: items, amounts and cooking state, as JSON that ollama's schema mode makes parse.
- Code matches each item by full-text search, with the model choosing among the top 5, takes grams from the portion tables, and sums the meal.
- Later, your foods: a small table filled from it the first time you log each food, with your portions and corrections.

## Consequences

- The reply lists the grams per item, so you can correct them by replying. Your corrections become your defaults.
- The file's size gets measured. With only the nutrients we use, it should take tens of MB.
