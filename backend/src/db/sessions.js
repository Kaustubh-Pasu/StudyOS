const crypto = require('crypto');
const { getDb, transaction } = require('./index');

// Study time. A session keeps its course when its topic is removed (the schema sets
// concept_id to NULL), and goes when its course does.

const COLUMNS = `id, course_id AS courseId, concept_id AS conceptId,
  started_at AS startedAt, studied_on AS studiedOn, seconds`;

// The course a topic belongs to, or null when there is no such topic.
function courseIdOfConcept(conceptId) {
  const row = getDb()
    .prepare(
      `SELECT modules.course_id AS courseId
       FROM concepts JOIN modules ON modules.id = concepts.module_id
       WHERE concepts.id = ?`
    )
    .get(conceptId);
  return row ? row.courseId : null;
}

// Stores a session and returns it. Nobody studies one topic twice from the same
// millisecond, so a session with the same start and topic is the same one: sent again after
// a lost answer or from a second tab, it isn't counted twice.
function saveSession({ courseId, conceptId, startedAt, studiedOn, seconds }) {
  return transaction(() => {
    const db = getDb();
    const saved = db
      .prepare(
        `SELECT ${COLUMNS} FROM sessions
         WHERE started_at = ? AND concept_id IS ? AND course_id IS ?`
      )
      .get(startedAt, conceptId, courseId);
    if (saved) return { ...saved };

    const session = { id: crypto.randomUUID(), courseId, conceptId, startedAt, studiedOn, seconds };
    db.prepare(
      `INSERT INTO sessions (id, course_id, concept_id, started_at, studied_on, seconds)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(session.id, courseId, conceptId, startedAt, studiedOn, seconds);
    return session;
  });
}

// Sessions in the order they started. `from` and `to` are the first and last day, and
// either can be left out.
function listSessions({ from, to } = {}) {
  return getDb()
    .prepare(
      `SELECT ${COLUMNS} FROM sessions
       WHERE studied_on >= COALESCE(?, studied_on) AND studied_on <= COALESCE(?, studied_on)
       ORDER BY started_at, id`
    )
    .all(from ?? null, to ?? null)
    .map((row) => ({ ...row }));
}

// Returns false when there is no such session.
function deleteSession(id) {
  return getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id).changes > 0;
}

// Map of concept id to the seconds studied. Topics without study time are not in it.
function secondsByConcept() {
  const rows = getDb()
    .prepare(
      `SELECT concept_id AS conceptId, SUM(seconds) AS seconds FROM sessions
       WHERE concept_id IS NOT NULL GROUP BY concept_id`
    )
    .all();
  return new Map(rows.map(({ conceptId, seconds }) => [conceptId, seconds]));
}

module.exports = { courseIdOfConcept, saveSession, listSessions, deleteSession, secondsByConcept };
