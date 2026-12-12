# Can slip: food photos

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 33
**Slice:** 8 · **About:** 1.5 days · **Mac:** yes
**Docs:** architecture sections 11 (Food, photo) and 16; research section 4 (Food and training); the risk "Memory on 32 GB with vision"

## Why

A photo is quicker than typing a meal. The first slice to slip if the milestone runs long.

## What

- **Compare 3 vision models** that fit in 32 GB, on 50 to 100 Nutrition5k images (license checked first) and your photos: items and grams against the truth, time per photo, and memory with the text model.
  - The results on your photos stay on the Mac. The Nutrition5k results can go in the repo.
- The chosen model goes in the model table. It loads on demand, one large model at a time, and photo tasks wait for a free slot.
- **The photo flow:** the vision model lists the items and grams, then the same database path as typed food (ticket 16).

## Done when

- The comparison is recorded in an ADR.
- A photo from your phone gets a reply with the grams per item, and corrections work as for typed food.
