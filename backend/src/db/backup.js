const { getDb, transaction } = require('./index');
const { createCourse, listCourses } = require('./courses');
const { getPreferences, savePreferences } = require('./preferences');
const { addProgress, getProgress } = require('./plan');

// Reads and writes whole sets of data, in the shape of the export file (see
// services/backupFile.js). Each write happens in full or not at all.

// ── reading ──────────────────────────────────────────────────────────────────

function readEverything() {
  const progress = getProgress();
  return {
    preferences: readPreferences(),
    courses: listCourses().map((course) => describeCourse(course, progress)),
  };
}

// Study modes are left out here because each course carries its own.
function readPreferences() {
  const saved = getPreferences();
  return saved && { availableDays: saved.availableDays, dailyHours: saved.dailyHours };
}

function describeCourse(course, progress) {
  return {
    id: course.id,
    name: course.name,
    mode: course.mode,
    createdAt: course.createdAt,
    confirmedAt: course.confirmedAt ?? null,
    files: course.files,
    modules: course.modules.map((mod) => ({
      name: mod.name,
      assessments: mod.assessmentDates,
      concepts: mod.concepts.map(({ id, name, difficulty }) => ({
        name,
        difficulty,
        ...progress.get(id),
      })),
    })),
  };
}

// ── writing ──────────────────────────────────────────────────────────────────

function replaceEverything({ preferences, courses }) {
  transaction(() => {
    emptyTables();
    if (preferences) savePreferences(preferences);
    for (const course of courses) insertCourse(course, (concept) => concept);
  });
}

// Adds courses without their planned dates; the caller plans them afterwards.
function addCourses(courses, { includeFinished }) {
  transaction(() => {
    for (const course of courses) {
      insertCourse(course, ({ finished }) => (includeFinished ? { finished } : {}));
    }
  });
}

// `progressOf` picks the { planned, finished } to keep for a concept.
function insertCourse({ modules, ...course }, progressOf) {
  const saved = createCourse({
    ...course,
    modules: modules.map(({ name, concepts, assessments }) => ({
      name,
      concepts,
      assessmentDates: assessments,
    })),
  });
  // Concepts get new ids, in the same order as in the file.
  saved.modules.forEach((mod, m) => {
    mod.concepts.forEach(({ id }, c) => addProgress(id, progressOf(modules[m].concepts[c])));
  });
}

function emptyTables() {
  // Everything else belongs to a course and cascades. To-dos and study time may have none.
  getDb().exec('DELETE FROM courses; DELETE FROM preferences; DELETE FROM todos; DELETE FROM sessions;');
}

// Deletes every row. The schema version stays, so the old JSON files are not
// imported again. SQLite leaves deleted text inside the file until VACUUM
// rewrites it, and VACUUM cannot run inside a transaction.
function clearEverything() {
  transaction(emptyTables);
  getDb().exec('VACUUM');
}

module.exports = { readEverything, replaceEverything, addCourses, clearEverything };
