# The nutrition database from USDA's data

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 01
**Slice:** 2 · **About:** 0.75 days · **Mac:** at the end
**Docs:** architecture section 11 (The nutrition database); research section 4 (Food and training); ADR 12

## Why

The numbers for food come from USDA's generic food data, kept on the Mac, since a search on USDA's own service would tell it what you eat.

## What

- `npm run nutrition:import` (`scripts/nutrition-import.ts`): downloads Foundation Foods, SR Legacy and FNDDS from USDA FoodData Central (public domain, CC0), keeps only the nutrients we use and the portions in grams, and writes `nutrition.db`, with a full-text index over the food names. The 2.9 GB branded set is skipped.
- **Where it lives:** `~/AI_Work/private-ai-live/nutrition.db`. Its data is public, so it sits where the service and coding sessions can both read it, and the import can run from either. This place is this ticket's choice; the architecture only says it's a separate file on the Mac.
- `src/ops/nutrition/`: search by name, with the top 5 and their portions.
- Tests use a small synthetic file, never the download.

## Done when

- The import runs on the Mac. The file's size and its number of foods are recorded here: the research expects about 13,000 foods and tens of MB (marked U).
- Tests on the synthetic file: "banana" finds "Bananas, raw" in the top 5, with its portions.

## Notes

- A coding session's sandbox may need USDA's download host allowed. Spike B's list of what the sandbox allows tells.
