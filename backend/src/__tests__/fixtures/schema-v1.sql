-- The database of schema version 1, as released. Never change this file: upgrade.test.js
-- uses it to check that data from that version survives.
  CREATE TABLE courses (id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT,
    created_at TEXT, confirmed_at TEXT) STRICT;
  CREATE TABLE modules (id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, name TEXT NOT NULL) STRICT;
  CREATE TABLE concepts (id TEXT PRIMARY KEY,
    module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, name TEXT NOT NULL, difficulty INTEGER NOT NULL) STRICT;
  CREATE TABLE assessments (id INTEGER PRIMARY KEY,
    module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, type TEXT, date TEXT, description TEXT) STRICT;
  CREATE TABLE preferences (id INTEGER PRIMARY KEY CHECK (id = 1),
    available_days TEXT NOT NULL, daily_hours REAL NOT NULL) STRICT;
  CREATE TABLE plan (concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
    planned_on TEXT NOT NULL, position INTEGER NOT NULL) STRICT;
  CREATE TABLE completions (concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
    planned_on TEXT NOT NULL, position INTEGER NOT NULL, finished_on TEXT NOT NULL) STRICT;
  PRAGMA user_version = 1;
