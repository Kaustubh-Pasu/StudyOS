const crypto = require('crypto');
const { getDb, transaction } = require('./index');

const DEFAULT_DIFFICULTY = 3;

function normalizeDifficulty(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_DIFFICULTY;
  return Math.min(5, Math.max(1, Math.round(value)));
}

// ── reading ──────────────────────────────────────────────────────────────────

function buildCourse(row) {
  const db = getDb();
  const concepts = db.prepare(
    'SELECT id, name, difficulty FROM concepts WHERE module_id = ? ORDER BY position'
  );
  const assessments = db.prepare(
    'SELECT type, date, description FROM assessments WHERE module_id = ? ORDER BY position'
  );
  const modules = db
    .prepare('SELECT id, name FROM modules WHERE course_id = ? ORDER BY position')
    .all(row.id)
    .map((mod) => ({
      id: mod.id,
      name: mod.name,
      concepts: concepts.all(mod.id).map((c) => ({ ...c })),
      assessmentDates: assessments.all(mod.id).map((a) => ({ ...a })),
    }));

  const files = db
    .prepare('SELECT name, added_at AS addedAt FROM course_files WHERE course_id = ? ORDER BY position')
    .all(row.id)
    .map((file) => ({ ...file }));

  const course = { id: row.id, name: row.name, createdAt: row.created_at };
  if (row.confirmed_at) course.confirmedAt = row.confirmed_at;
  return { ...course, mode: row.mode, files, modules };
}

function listCourses() {
  const rows = getDb().prepare('SELECT * FROM courses ORDER BY id').all();
  return rows.map(buildCourse);
}

function getCourse(id) {
  const row = getDb().prepare('SELECT * FROM courses WHERE id = ?').get(id);
  return row ? buildCourse(row) : null;
}

// ── writing ──────────────────────────────────────────────────────────────────

function createCourse({ id, name, mode, createdAt, confirmedAt, files = [], modules }) {
  transaction(() => {
    getDb()
      .prepare('INSERT INTO courses (id, name, mode, created_at, confirmed_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, name, mode ?? null, createdAt ?? null, confirmedAt ?? null);
    syncModules(id, modules);
    addCourseFiles(id, files);
  });
  return getCourse(id);
}

// Adds to the course's list of files, after the ones already there. `files` holds
// { name, addedAt }; the files themselves are never stored.
function addCourseFiles(courseId, files) {
  transaction(() => {
    const db = getDb();
    const { next } = db
      .prepare('SELECT COALESCE(MAX(position) + 1, 0) AS next FROM course_files WHERE course_id = ?')
      .get(courseId);
    const insert = db.prepare(
      'INSERT INTO course_files (course_id, position, name, added_at) VALUES (?, ?, ?, ?)'
    );
    files.forEach(({ name, addedAt }, i) => insert.run(courseId, next + i, name, addedAt));
  });
}

// Also sets the name and confirmedAt when they are given. Returns null when the
// course does not exist.
function updateModules(id, modules, { confirmedAt, name } = {}) {
  return transaction(() => {
    const db = getDb();
    if (!db.prepare('SELECT 1 FROM courses WHERE id = ?').get(id)) return null;
    if (confirmedAt !== undefined) {
      db.prepare('UPDATE courses SET confirmed_at = ? WHERE id = ?').run(confirmedAt, id);
    }
    if (name !== undefined) db.prepare('UPDATE courses SET name = ? WHERE id = ?').run(name, id);
    syncModules(id, modules);
    return getCourse(id);
  });
}

function deleteCourse(id) {
  const result = getDb().prepare('DELETE FROM courses WHERE id = ?').run(id);
  return result.changes > 0;
}

// Makes the stored modules, concepts and assessments of a course match the
// given tree. A module or concept id is kept only if it already belongs to
// this course and has not been used yet in this call; anything else gets a
// fresh id. Surviving rows are updated in place — deleting and re-inserting
// them would cascade to a concept's plan and completion rows.
function syncModules(courseId, modules) {
  const db = getDb();
  const knownModules = idSet(db.prepare('SELECT id FROM modules WHERE course_id = ?').all(courseId));
  const knownConcepts = idSet(
    db
      .prepare(
        `SELECT concepts.id FROM concepts
         JOIN modules ON modules.id = concepts.module_id WHERE modules.course_id = ?`
      )
      .all(courseId)
  );
  const keptModules = new Set();
  const keptConcepts = new Set();

  modules.forEach((mod, position) => {
    const moduleId = claimId(mod.id, knownModules, keptModules);
    upsertModule(courseId, moduleId, position, mod.name, knownModules.has(moduleId));
    syncAssessments(moduleId, mod.assessmentDates ?? []);

    (mod.concepts ?? []).forEach((concept, conceptPosition) => {
      const conceptId = claimId(concept.id, knownConcepts, keptConcepts);
      upsertConcept(moduleId, conceptId, conceptPosition, concept, knownConcepts.has(conceptId));
    });
  });

  // Concepts first: a removed module would otherwise cascade to concepts that
  // were moved out of it and are being kept.
  for (const conceptId of knownConcepts) {
    if (!keptConcepts.has(conceptId)) deleteById('concepts', conceptId);
  }
  for (const moduleId of knownModules) {
    if (!keptModules.has(moduleId)) deleteById('modules', moduleId);
  }
}

function idSet(rows) {
  return new Set(rows.map((row) => row.id));
}

function claimId(candidate, known, claimed) {
  const id = known.has(candidate) && !claimed.has(candidate) ? candidate : crypto.randomUUID();
  claimed.add(id);
  return id;
}

function deleteById(table, id) {
  getDb().prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
}

function upsertModule(courseId, id, position, name, exists) {
  const db = getDb();
  if (exists) {
    db.prepare('UPDATE modules SET position = ?, name = ? WHERE id = ?').run(position, name, id);
  } else {
    db.prepare('INSERT INTO modules (id, course_id, position, name) VALUES (?, ?, ?, ?)').run(
      id,
      courseId,
      position,
      name
    );
  }
}

function upsertConcept(moduleId, id, position, concept, exists) {
  const db = getDb();
  const difficulty = normalizeDifficulty(concept.difficulty);
  if (exists) {
    db.prepare(
      'UPDATE concepts SET module_id = ?, position = ?, name = ?, difficulty = ? WHERE id = ?'
    ).run(moduleId, position, concept.name, difficulty, id);
  } else {
    db.prepare(
      'INSERT INTO concepts (id, module_id, position, name, difficulty) VALUES (?, ?, ?, ?, ?)'
    ).run(id, moduleId, position, concept.name, difficulty);
  }
}

// Assessments carry no progress, so they are simply replaced.
// The AI or an old file may give a number or other non-text value; the column is TEXT.
function textOrNull(value) {
  if (value === undefined || value === null) return null;
  return typeof value === 'string' ? value : String(value);
}

function syncAssessments(moduleId, assessments) {
  const db = getDb();
  db.prepare('DELETE FROM assessments WHERE module_id = ?').run(moduleId);
  const insert = db.prepare(
    'INSERT INTO assessments (module_id, position, type, date, description) VALUES (?, ?, ?, ?, ?)'
  );
  assessments
    .filter((a) => typeof a === 'object' && a !== null)
    .forEach((a, position) => {
      insert.run(moduleId, position, textOrNull(a.type), textOrNull(a.date), textOrNull(a.description));
    });
}

module.exports = {
  createCourse,
  addCourseFiles,
  listCourses,
  getCourse,
  updateModules,
  deleteCourse,
};
