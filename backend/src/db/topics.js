const { getDb } = require('./index');

// Topics are called concepts in the tables. A topic is finished when it has a completion,
// planned when it is in the plan, and unplanned otherwise.
const TOPICS = `
  SELECT concepts.id AS id, concepts.name AS name, concepts.difficulty AS difficulty,
         modules.name AS moduleName, courses.id AS courseId, courses.name AS courseName,
         CASE WHEN completions.concept_id IS NOT NULL THEN 'finished'
              WHEN plan.concept_id IS NOT NULL THEN 'planned'
              ELSE 'unplanned' END AS status,
         COALESCE(completions.planned_on, plan.planned_on) AS plannedOn,
         completions.finished_on AS finishedOn
  FROM concepts
  JOIN modules ON modules.id = concepts.module_id
  JOIN courses ON courses.id = modules.course_id
  LEFT JOIN plan ON plan.concept_id = concepts.id
  LEFT JOIN completions ON completions.concept_id = concepts.id`;

const COURSE_ORDER = 'ORDER BY courses.id, modules.position, concepts.position';

// ── reading ──────────────────────────────────────────────────────────────────

function listTopics() {
  return getDb()
    .prepare(`${TOPICS} ${COURSE_ORDER}`)
    .all()
    .map(({ id, name, courseId, courseName, status }) => ({ id, name, courseId, courseName, status }));
}

// The topics before and after this one in its course, across modules.
function getNeighbors(id, courseId) {
  const topics = getDb()
    .prepare(
      `SELECT concepts.id AS id, concepts.name AS name
       FROM concepts
       JOIN modules ON modules.id = concepts.module_id
       JOIN courses ON courses.id = modules.course_id
       WHERE courses.id = ? ${COURSE_ORDER}`
    )
    .all(courseId)
    .map((row) => ({ ...row }));
  const index = topics.findIndex((topic) => topic.id === id);
  return { previous: topics[index - 1] ?? null, next: topics[index + 1] ?? null };
}

// Everything stored about one topic, or null when there is no such topic.
function getTopic(id) {
  const db = getDb();
  const topic = db.prepare(`${TOPICS} WHERE concepts.id = ?`).get(id);
  if (!topic) return null;

  const notes = db.prepare('SELECT body FROM topic_notes WHERE concept_id = ?').get(id);
  const guide = db.prepare('SELECT content FROM topic_guides WHERE concept_id = ?').get(id);
  const { seconds } = db
    .prepare('SELECT COALESCE(SUM(seconds), 0) AS seconds FROM sessions WHERE concept_id = ?')
    .get(id);
  return {
    ...topic,
    notes: notes?.body ?? '',
    guide: guide ? JSON.parse(guide.content) : null,
    secondsStudied: seconds,
    neighbors: getNeighbors(id, topic.courseId),
  };
}

function hasTopic(id) {
  return getDb().prepare('SELECT 1 FROM concepts WHERE id = ?').get(id) !== undefined;
}

// The questions the student already has for a topic, so that new ones can differ.
function listCardFronts(id) {
  return getDb()
    .prepare("SELECT front FROM cards WHERE concept_id = ? AND kind = 'card' ORDER BY created_on, id")
    .all(id)
    .map((row) => row.front);
}

// ── writing ──────────────────────────────────────────────────────────────────

// Notes with nothing in them are removed.
function saveNotes(id, notes) {
  const db = getDb();
  if (notes.trim() === '') {
    db.prepare('DELETE FROM topic_notes WHERE concept_id = ?').run(id);
    return;
  }
  db.prepare(
    `INSERT INTO topic_notes (concept_id, body, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (concept_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`
  ).run(id, notes, new Date().toISOString());
}

// Replaces the topic's guide. Returns false when the topic is gone: a model can take minutes
// to write one, and the course may have been edited since.
function saveGuide(id, guide) {
  const { changes } = getDb()
    .prepare(
      `INSERT INTO topic_guides (concept_id, content, created_at)
       SELECT id, ?, ? FROM concepts WHERE id = ?
       ON CONFLICT (concept_id) DO UPDATE SET content = excluded.content, created_at = excluded.created_at`
    )
    .run(JSON.stringify(guide), new Date().toISOString(), id);
  return changes > 0;
}

module.exports = { listTopics, getTopic, hasTopic, listCardFronts, saveNotes, saveGuide };
