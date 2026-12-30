const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { databasePath } = require('../lib/paths');

// Each entry upgrades the schema by one version; index + 1 is the version it
// produces. Never edit a released entry — append a new one instead.
const MIGRATIONS = [
  `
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
  `,
  `
  CREATE TABLE course_files (id INTEGER PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, name TEXT NOT NULL, added_at TEXT NOT NULL) STRICT;
  `,
  // What a student does with the plan every day. Recall cards, notes and guides belong to a
  // topic and go with it. Study time stays when its topic is removed, but not its course.
  `
  CREATE TABLE topic_notes (concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
    body TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE topic_guides (concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
    content TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
  CREATE TABLE cards (id TEXT PRIMARY KEY,
    concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('topic', 'card')),
    front TEXT NOT NULL, back TEXT NOT NULL, created_on TEXT NOT NULL, due_on TEXT NOT NULL,
    interval_days INTEGER NOT NULL, ease REAL NOT NULL,
    reps INTEGER NOT NULL, lapses INTEGER NOT NULL) STRICT;
  CREATE INDEX cards_by_topic ON cards(concept_id);
  CREATE UNIQUE INDEX one_topic_card ON cards(concept_id) WHERE kind = 'topic';
  CREATE TABLE reviews (id INTEGER PRIMARY KEY,
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    reviewed_on TEXT NOT NULL, rating TEXT NOT NULL) STRICT;
  CREATE INDEX reviews_by_card ON reviews(card_id);
  CREATE TABLE sessions (id TEXT PRIMARY KEY,
    course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
    concept_id TEXT REFERENCES concepts(id) ON DELETE SET NULL,
    started_at TEXT NOT NULL, studied_on TEXT NOT NULL, seconds INTEGER NOT NULL) STRICT;
  CREATE INDEX sessions_by_day ON sessions(studied_on);
  CREATE TABLE todos (id TEXT PRIMARY KEY,
    course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
    title TEXT NOT NULL, due_on TEXT, due_time TEXT, done_on TEXT, created_at TEXT NOT NULL) STRICT;
  CREATE TABLE grades (id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, name TEXT NOT NULL,
    weight REAL NOT NULL, score REAL, max_score REAL NOT NULL) STRICT;
  CREATE TABLE grade_targets (course_id TEXT PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
    target REAL NOT NULL) STRICT;
  `,
];

let db = null;

function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(databasePath()), { recursive: true });
  db = new DatabaseSync(databasePath());
  // The connection is stored before setup so code that runs during setup can
  // call getDb() and transaction() and reuse it. If setup fails, nothing
  // half-set-up is kept.
  try {
    db.exec('PRAGMA foreign_keys = ON');
    applyMigrations(db);
  } catch (err) {
    closeDb();
    throw err;
  }
  return db;
}

function closeDb() {
  if (!db) return;
  const connection = db;
  db = null;
  connection.close();
}

// Runs fn in a transaction: commits on return, rolls back if it throws. Inside
// an open transaction it just calls fn, so the outermost call decides.
function transaction(fn) {
  const connection = getDb();
  if (connection.isTransaction) return fn();
  connection.exec('BEGIN');
  try {
    const result = fn();
    connection.exec('COMMIT');
    return result;
  } catch (err) {
    if (connection.isTransaction) connection.exec('ROLLBACK');
    throw err;
  }
}

function applyMigrations(connection) {
  const current = connection.prepare('PRAGMA user_version').get().user_version;
  if (current > MIGRATIONS.length) {
    throw new Error(
      `This database was created by a newer version of StudyOS (schema ${current}, ` +
        `this version supports up to ${MIGRATIONS.length}). Update StudyOS to open it.`
    );
  }
  if (current === MIGRATIONS.length) return;

  // One transaction, so a failed upgrade leaves the database as it was.
  transaction(() => {
    for (const sql of MIGRATIONS.slice(current)) connection.exec(sql);
    connection.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    // A new database starts from the JSON files older versions kept. This comes after
    // every migration, because the import uses the current code and so the current
    // schema. Loaded here because it uses this module's getDb().
    if (current === 0) require('./importJson').importJson();
  });
}

module.exports = { getDb, closeDb, transaction };
