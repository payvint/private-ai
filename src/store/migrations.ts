import type { DatabaseSync } from "node:sqlite";
import { number } from "./rows.ts";
import { transaction } from "./transaction.ts";

/**
 * The schema, one entry per version: entry N upgrades the database from version N-1 to N. Only ever add entries; an
 * applied entry never changes.
 */
export const MIGRATIONS: readonly string[] = [
	`
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  plan TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE steps (
  task_id TEXT NOT NULL REFERENCES tasks (id),
  step TEXT NOT NULL,
  result TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (task_id, step)
) STRICT;

CREATE TABLE questions (
  id INTEGER PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks (id),
  step TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT,
  asked_at TEXT NOT NULL,
  answered_at TEXT
) STRICT;

CREATE TABLE weights (
  id INTEGER PRIMARY KEY,
  measured_at TEXT NOT NULL,
  kg REAL NOT NULL CHECK (kg > 0)
) STRICT;

CREATE TABLE memory_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('fact', 'lesson')),
  uses INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
  helped INTEGER NOT NULL DEFAULT 0 CHECK (helped >= 0)
) STRICT;

CREATE TABLE memory_versions (
  item_id TEXT NOT NULL REFERENCES memory_items (id),
  version INTEGER NOT NULL,
  body TEXT NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('private', 'public')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_id, version)
) STRICT;

CREATE TABLE task_summaries (
  task_id TEXT PRIMARY KEY REFERENCES tasks (id),
  body TEXT NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('private', 'public')),
  created_at TEXT NOT NULL
) STRICT;

CREATE VIRTUAL TABLE search_index USING fts5 (body, kind UNINDEXED, ref UNINDEXED, label UNINDEXED);

CREATE TABLE tool_outputs (
  id INTEGER PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks (id),
  step TEXT NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('private', 'public')),
  digest TEXT NOT NULL,
  body TEXT NOT NULL,
  saved_at TEXT NOT NULL
) STRICT;

CREATE TABLE calls (
  id INTEGER PRIMARY KEY,
  task_id TEXT,
  step TEXT,
  side TEXT NOT NULL CHECK (side IN ('mac', 'claude')),
  mode TEXT NOT NULL CHECK (mode IN ('claude', 'local')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  effort TEXT,
  request TEXT NOT NULL,
  response TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_tokens INTEGER,
  cost REAL NOT NULL CHECK (cost >= 0),
  plan_usage TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  manifest TEXT,
  labels TEXT,
  gateway_decision TEXT NOT NULL
) STRICT;

CREATE TABLE telegram_updates (
  update_id INTEGER PRIMARY KEY,
  received_at TEXT NOT NULL,
  body TEXT NOT NULL
) STRICT;

CREATE TABLE telegram_offset (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  next_update INTEGER NOT NULL
) STRICT;

CREATE TABLE jobs (
  name TEXT PRIMARY KEY,
  schedule TEXT NOT NULL,
  last_run_at TEXT,
  last_result TEXT
) STRICT;
`,
`
ALTER TABLE telegram_updates ADD COLUMN handled_at TEXT;
ALTER TABLE telegram_updates ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE questions ADD COLUMN choices TEXT;

CREATE TABLE telegram_messages (
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  question_id INTEGER NOT NULL REFERENCES questions (id),
  role TEXT NOT NULL CHECK (role IN ('question', 'comment')),
  PRIMARY KEY (chat_id, message_id)
) STRICT;
`,
`
CREATE TABLE task_messages (
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks (id),
  role TEXT NOT NULL CHECK (role IN ('origin', 'reply', 'ask')),
  kind TEXT,
  at TEXT NOT NULL,
  PRIMARY KEY (chat_id, message_id, task_id)
) STRICT;

CREATE TABLE decisions (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('binding', 'reading', 'overrule')),
  task_id TEXT,
  detail TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
`,
`
ALTER TABLE weights ADD COLUMN task_id TEXT REFERENCES tasks (id);

CREATE TABLE lesson_candidates (
  id INTEGER PRIMARY KEY,
  task_id TEXT REFERENCES tasks (id),
  workflow TEXT NOT NULL,
  body TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
`,
`
-- Notes sent while a task works (ticket 14). Each note is recorded before it is sent, so none is sent twice.
CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks (id),
  kind TEXT NOT NULL CHECK (kind IN ('working', 'blocked', 'resumed', 'outside')),
  body TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
`,
`
-- The text of each context part, by its version (the hash of the text), so a past context can be rebuilt (ticket 42).
CREATE TABLE context_texts (
  hash TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('private', 'public')),
  text TEXT NOT NULL,
  first_at TEXT NOT NULL
) STRICT;
`,
`
-- The pairing (ticket 46): the paired chat and any open code. One row; the code is kept only as a salted hash.
CREATE TABLE pairing (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  chat_id INTEGER,
  salt TEXT,
  hash TEXT,
  expires_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0
) STRICT;
`,
`
-- The outputs of each plan step (ticket 40). A step saved here does not run its op again.
CREATE TABLE step_results (
  task_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  output TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (task_id, step_id)
) STRICT;
`,
`
-- The side effects of each step (ticket 41). An effect is keyed by its task, step and number in the step; a step that runs again
-- skips the effects recorded here.
CREATE TABLE effects (
  task_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  kind TEXT NOT NULL,
  result TEXT,
  at TEXT NOT NULL,
  PRIMARY KEY (task_id, step_id, n)
) STRICT;
`,
`
-- A weight that a later amendment changed or removed (ticket 43). A row is never edited: the task that replaced or removed it is
-- named here, and the trend reads only rows nobody superseded.
ALTER TABLE weights ADD COLUMN superseded_by TEXT REFERENCES tasks (id);
`,
`
-- The chat history (ticket 49): your messages and the bot's, kept private. A message is kept once, by its chat and message ID.
CREATE TABLE chat_history (
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  from_you INTEGER NOT NULL CHECK (from_you IN (0, 1)),
  text TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (chat_id, message_id)
) STRICT;
`,
`
-- The meals you logged (ticket 16). A meal is never edited: a correction stores its replacement, and superseded_by names the task
-- that replaced it, as weights do. Each item keeps its grams, its range and its nutrients for those grams (NULL when USDA has none).
CREATE TABLE meals (
  id INTEGER PRIMARY KEY,
  task_id TEXT NOT NULL UNIQUE,
  eaten_at TEXT NOT NULL,
  superseded_by TEXT
) STRICT;

CREATE TABLE meal_items (
  meal_id INTEGER NOT NULL REFERENCES meals (id),
  n INTEGER NOT NULL,
  food_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  words TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0),
  low_grams REAL NOT NULL,
  high_grams REAL NOT NULL,
  kcal REAL,
  protein REAL,
  fat REAL,
  carbs REAL,
  PRIMARY KEY (meal_id, n)
) STRICT;

-- Your default grams for a food, from your corrections (ticket 16). One row per food.
CREATE TABLE food_defaults (
  food_id INTEGER PRIMARY KEY,
  grams REAL NOT NULL CHECK (grams > 0),
  set_at TEXT NOT NULL
) STRICT;
`,
`
-- The trainings you logged (ticket 17). A training is never edited: a change stores it again, superseded_by names the task that changed
-- or removed it, and replaced_by names the row that replaced it (none for a current training and for a removed one). A task can log
-- several trainings (a run and a lift in one message), numbered n within the task. An exercise is one row per key (its name in
-- letters and digits, singular), so "pull ups" and "Pull-ups" are one.
CREATE TABLE exercises (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
) STRICT;

CREATE TABLE trainings (
  id INTEGER PRIMARY KEY,
  task_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  done_at TEXT NOT NULL,
  sport TEXT NOT NULL,
  distance_km REAL CHECK (distance_km IS NULL OR distance_km > 0),
  seconds INTEGER CHECK (seconds IS NULL OR seconds > 0),
  hr INTEGER CHECK (hr IS NULL OR hr > 0),
  felt TEXT,
  words TEXT NOT NULL,
  superseded_by TEXT,
  replaced_by INTEGER REFERENCES trainings (id),
  UNIQUE (task_id, n)
) STRICT;

CREATE INDEX trainings_done_at ON trainings (done_at);

CREATE TABLE training_sets (
  training_id INTEGER NOT NULL REFERENCES trainings (id),
  n INTEGER NOT NULL,
  exercise_id INTEGER NOT NULL REFERENCES exercises (id),
  reps INTEGER,
  kg REAL,
  seconds INTEGER,
  PRIMARY KEY (training_id, n)
) STRICT;
`,
`
-- Your feedback on a reply (ticket 27, pulled forward). A message is kept once, by its chat and message ID.
CREATE TABLE feedback (id INTEGER PRIMARY KEY, task_id TEXT REFERENCES tasks (id), chat_id INTEGER NOT NULL, message_id INTEGER NOT NULL, reply_to INTEGER, text TEXT NOT NULL, at TEXT NOT NULL, UNIQUE (chat_id, message_id)) STRICT;
`,
];

/**
 * Brings the schema up to date. Each pending entry runs in its own transaction, together with the version number, so a
 * failed entry changes nothing and the next start retries it. A database newer than this code is refused.
 */
export function migrate(db: DatabaseSync, migrations: readonly string[]): void {
	const current = userVersion(db);
	if (current > migrations.length) {
		throw new Error(`The database is at version ${current}, newer than this code (${migrations.length}). Nothing was changed.`);
	}
	for (const [index, sql] of migrations.entries()) {
		if (index < current) continue;
		transaction(db, () => {
			db.exec(sql);
			// An integer from our own list, so interpolating it is safe: PRAGMA takes no parameters.
			db.exec(`PRAGMA user_version = ${index + 1}`);
		});
	}
}

export function userVersion(db: DatabaseSync): number {
	return number(db.prepare("PRAGMA user_version").get(), "user_version");
}
