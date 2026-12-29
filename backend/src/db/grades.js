const crypto = require('crypto');
const { getDb, transaction } = require('./index');

function readCourseGrades(db, courseRow) {
  const targetRow = db
    .prepare('SELECT target FROM grade_targets WHERE course_id = ?')
    .get(courseRow.id);
  const items = db
    .prepare(
      'SELECT id, name, weight, score, max_score AS maxScore FROM grades WHERE course_id = ? ORDER BY position'
    )
    .all(courseRow.id)
    .map((item) => ({
      id: item.id,
      name: item.name,
      weight: item.weight,
      score: item.score ?? null,
      maxScore: item.maxScore,
    }));

  return {
    courseId: courseRow.id,
    courseName: courseRow.name,
    target: targetRow ? targetRow.target : null,
    items,
  };
}

function listGrades() {
  const db = getDb();
  const courses = db.prepare('SELECT id, name FROM courses ORDER BY id').all();
  return courses.map((course) => readCourseGrades(db, course));
}

function getCourseGrades(courseId) {
  const db = getDb();
  const course = db.prepare('SELECT id, name FROM courses WHERE id = ?').get(courseId);
  if (!course) return null;
  return readCourseGrades(db, course);
}

// Replaces all grade items and the target for a course in one transaction.
// Existing item ids that belong to this course are preserved; anything new or
// duplicated gets a fresh UUID.
function replaceCourseGrades(courseId, { target, items }) {
  return transaction(() => {
    const db = getDb();
    const course = db.prepare('SELECT id, name FROM courses WHERE id = ?').get(courseId);
    if (!course) return null;

    const knownIds = new Set(
      db.prepare('SELECT id FROM grades WHERE course_id = ?').all(courseId).map((r) => r.id)
    );
    const keptIds = new Set();

    db.prepare('DELETE FROM grades WHERE course_id = ?').run(courseId);
    const insert = db.prepare(
      'INSERT INTO grades (id, course_id, position, name, weight, score, max_score) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );

    items.forEach((item, position) => {
      const id =
        item.id && knownIds.has(item.id) && !keptIds.has(item.id) ? item.id : crypto.randomUUID();
      keptIds.add(id);
      insert.run(id, courseId, position, item.name, item.weight, item.score, item.maxScore);
    });

    if (target === null) {
      db.prepare('DELETE FROM grade_targets WHERE course_id = ?').run(courseId);
    } else {
      db.prepare(
        'INSERT INTO grade_targets (course_id, target) VALUES (?, ?) ON CONFLICT(course_id) DO UPDATE SET target = excluded.target'
      ).run(courseId, target);
    }

    return readCourseGrades(db, course);
  });
}

module.exports = { listGrades, getCourseGrades, replaceCourseGrades };
