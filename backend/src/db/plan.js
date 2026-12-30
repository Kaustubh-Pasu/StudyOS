const { getDb, transaction } = require('./index');

// The plan (what is still to do) and completions (what is done) live in
// separate tables, so rebuilding the plan can never erase finished work.

// ── plan ─────────────────────────────────────────────────────────────────────

function getPlan() {
  return getDb()
    .prepare(
      `SELECT concept_id AS conceptId, planned_on AS date, position
       FROM plan ORDER BY planned_on, position, concept_id`
    )
    .all()
    .map((row) => ({ ...row }));
}

// Swaps in a whole new plan. Finished work is not touched. If any entry is
// rejected (for example an unknown concept) the old plan stays as it was.
function replacePlan(entries) {
  transaction(() => {
    const db = getDb();
    db.exec('DELETE FROM plan');
    const insert = db.prepare('INSERT INTO plan (concept_id, planned_on, position) VALUES (?, ?, ?)');
    for (const { conceptId, date, position } of entries) {
      insert.run(conceptId, date, position);
    }
  });
}

// ── finished work ────────────────────────────────────────────────────────────

function getFinished() {
  return getDb()
    .prepare(
      `SELECT completions.concept_id AS conceptId, concepts.difficulty AS difficulty,
              completions.finished_on AS finishedOn
       FROM completions JOIN concepts ON concepts.id = completions.concept_id
       ORDER BY completions.finished_on, completions.concept_id`
    )
    .all()
    .map((row) => ({ ...row }));
}

// Marks a concept finished on `today`, keeping the date and position it was
// planned for. Finishing again is a no-op that keeps the first finish date.
// Returns false when the concept is neither planned nor already finished.
function completeConcept(conceptId, today) {
  return transaction(() => {
    const db = getDb();
    if (db.prepare('SELECT 1 FROM completions WHERE concept_id = ?').get(conceptId)) return true;

    const planned = db
      .prepare('SELECT planned_on, position FROM plan WHERE concept_id = ?')
      .get(conceptId);
    if (!planned) return false;

    db.prepare(
      'INSERT INTO completions (concept_id, planned_on, position, finished_on) VALUES (?, ?, ?, ?)'
    ).run(conceptId, planned.planned_on, planned.position, today);
    db.prepare('DELETE FROM plan WHERE concept_id = ?').run(conceptId);
    return true;
  });
}

// Undoes completeConcept: the concept is work to do again, on the day it was planned for.
// Returns false when there is no such finished concept or planned one.
function reopenConcept(conceptId) {
  return transaction(() => {
    const db = getDb();
    if (db.prepare('SELECT 1 FROM plan WHERE concept_id = ?').get(conceptId)) return true;

    const finished = db
      .prepare('SELECT planned_on, position FROM completions WHERE concept_id = ?')
      .get(conceptId);
    if (!finished) return false;

    db.prepare('INSERT INTO plan (concept_id, planned_on, position) VALUES (?, ?, ?)').run(
      conceptId,
      finished.planned_on,
      finished.position
    );
    db.prepare('DELETE FROM completions WHERE concept_id = ?').run(conceptId);
    return true;
  });
}

// Moves unfinished work to the end of another day. The next rebuild plans it again.
// Returns false when the concept isn't planned.
function moveConcept(conceptId, date) {
  return transaction(() => {
    const db = getDb();
    const planned = db.prepare('SELECT planned_on FROM plan WHERE concept_id = ?').get(conceptId);
    if (!planned) return false;
    if (planned.planned_on === date) return true;
    const { next } = db
      .prepare(
        `SELECT COALESCE(MAX(position), -1) + 1 AS next FROM (
           SELECT position FROM plan WHERE planned_on = ?
           UNION ALL SELECT position FROM completions WHERE planned_on = ?)`
      )
      .get(date, date);
    db.prepare('UPDATE plan SET planned_on = ?, position = ? WHERE concept_id = ?').run(date, next, conceptId);
    return true;
  });
}

// ── export and import ────────────────────────────────────────────────────────

// Map of concept id to { planned: { date, position } } or
// { finished: { plannedOn, position, finishedOn } }.
function getProgress() {
  const db = getDb();
  const progress = new Map();
  for (const { conceptId, date, position } of getPlan()) {
    progress.set(conceptId, { planned: { date, position } });
  }
  for (const row of db.prepare('SELECT * FROM completions').all()) {
    const { concept_id: conceptId, planned_on: plannedOn, position, finished_on: finishedOn } = row;
    progress.set(conceptId, { finished: { plannedOn, position, finishedOn } });
  }
  return progress;
}

// Stores what getProgress returned for a concept that has no progress yet.
function addProgress(conceptId, { planned, finished }) {
  const db = getDb();
  if (planned) {
    db.prepare('INSERT INTO plan (concept_id, planned_on, position) VALUES (?, ?, ?)').run(
      conceptId,
      planned.date,
      planned.position
    );
  }
  if (finished) {
    db.prepare(
      'INSERT INTO completions (concept_id, planned_on, position, finished_on) VALUES (?, ?, ?, ?)'
    ).run(conceptId, finished.plannedOn, finished.position, finished.finishedOn);
  }
}

// ── combined view ────────────────────────────────────────────────────────────

// { [date]: Task[] } with dates ascending and tasks ordered by position, then
// concept id. Finished tasks appear on the date they were planned for.
// Returns null when nothing is planned or finished.
function getSchedule() {
  const rows = getDb()
    .prepare(
      `SELECT entries.planned_on AS date, entries.completed AS completed,
              concepts.id AS id, concepts.name AS conceptName,
              concepts.difficulty AS difficulty,
              courses.id AS courseId, courses.name AS courseName
       FROM (
         SELECT concept_id, planned_on, position, 0 AS completed FROM plan
         UNION ALL
         SELECT concept_id, planned_on, position, 1 AS completed FROM completions
       ) AS entries
       JOIN concepts ON concepts.id = entries.concept_id
       JOIN modules ON modules.id = concepts.module_id
       JOIN courses ON courses.id = modules.course_id
       ORDER BY entries.planned_on, entries.position, concepts.id`
    )
    .all();
  if (rows.length === 0) return null;

  const schedule = {};
  for (const { date, completed, ...task } of rows) {
    (schedule[date] ??= []).push({ ...task, completed: completed === 1 });
  }
  return schedule;
}

module.exports = {
  getPlan,
  replacePlan,
  getFinished,
  completeConcept,
  reopenConcept,
  moveConcept,
  getProgress,
  addProgress,
  getSchedule,
};
