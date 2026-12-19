/**
 * The SQL of nutrition.db (ADR 12). Values are per 100 g, NULL when USDA gives no value. The full-text index uses the
 * porter stemmer, so "banana" finds "Bananas, raw". The file is rebuilt whole by each import, so it has no migrations.
 */
export const NUTRITION_SCHEMA = `
CREATE TABLE foods (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  kcal REAL,
  protein REAL,
  fat REAL,
  carbs REAL,
  fiber REAL
) STRICT;

CREATE TABLE portions (
  food_id INTEGER NOT NULL REFERENCES foods (id),
  label TEXT NOT NULL,
  grams REAL NOT NULL CHECK (grams > 0)
) STRICT;

CREATE INDEX portions_food ON portions (food_id);

CREATE VIRTUAL TABLE foods_fts USING fts5(
  name,
  content='foods',
  content_rowid='id',
  tokenize='porter unicode61'
);

CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
`;
