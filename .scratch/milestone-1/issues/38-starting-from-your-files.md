# Can slip: starting from your files

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 33
**Slice:** 11 · **About:** 1.5 days · **Mac:** at the end, with your files, which never enter the repo
**Docs:** architecture section 11 (Starting from your files); ADR 20; the risk "Reading your files and your chat"

## Why

Your files with meal and activity statistics start the database, so trends and the training brief have history from the first day.

## What

- **`/files`:** for each file in `~/PrivateAI/data/inbox`, code reads its columns and a few rows, and the local model maps the columns to the logs: the date, the food and amount, calories and protein; the sport, distance, duration, pace and heart rate.
- **You check:** the mapping, the first rows as they would be stored, the number of rows and the date range, with [Import] [Don't] [Comment]. A comment corrects the mapping.
- **Code reads every row** with that mapping, and checks each value. Rows it can't read are listed, never guessed.
- **Then proposals,** each for your approval: your usual portions, the exercise names you use, and profile facts such as your training paces.
- A mapping is saved for its file's columns, so a file of the same kind is read without asking again. Reading the same file twice is safe: rows are matched by their date and content.
- Everything runs on the Mac, and nothing goes to Claude. Start with the formats your files use, such as CSV.

## Done when

- Tests on synthetic files: the mapping, every row read or listed, and a second read that adds nothing.
- On the Mac: your files are read in, after you've checked the mapping and the first rows.
