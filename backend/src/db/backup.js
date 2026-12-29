const crypto = require('crypto');
const { getDb, transaction } = require('./index');
const { createCourse, listCourses } = require('./courses');
const { getPreferences, savePreferences } = require('./preferences');
const { addProgress, getProgress } = require('./plan');
const { clampDate } = require('../lib/dates');

// Reads and writes whole sets of data, in the shape of the export file (see
// services/backupFile.js). Each write happens in full or not at all.

// ── reading ──────────────────────────────────────────────────────────────────

function readEverything() {
  const study = readStudy();
  return {
    preferences: readPreferences(),
    courses: listCourses().map((course) => describeCourse(course, study)),
    todos: readTodos(),
    sessions: study.sessions(null).map(({ conceptId, ...session }) => session),
  };
}

// Study modes are left out here because each course carries its own.
function readPreferences() {
  const saved = getPreferences();
  return saved && { availableDays: saved.availableDays, dailyHours: saved.dailyHours };
}

const select = (sql) => getDb().prepare(sql).all().map((row) => ({ ...row }));

// Groups rows by one of their columns, which is then left out of them. Returns a function
// that gives the rows of one value.
function selectBy(column, sql) {
  const groups = Map.groupBy(select(sql), (row) => row[column]);
  return (value) => (groups.get(value) ?? []).map(({ [column]: _group, ...row }) => row);
}

// What the student did with each topic and course, read once for all of them.
// Rows come in the order they were added.
function readStudy() {
  const progress = getProgress();
  const notes = selectBy('conceptId', 'SELECT concept_id AS conceptId, body FROM topic_notes');
  const guides = selectBy('conceptId', 'SELECT concept_id AS conceptId, content FROM topic_guides');
  const reviews = selectBy(
    'cardId',
    'SELECT card_id AS cardId, reviewed_on AS reviewedOn, rating FROM reviews ORDER BY id'
  );
  const cards = selectBy(
    'conceptId',
    `SELECT concept_id AS conceptId, id, kind, front, back, created_on AS createdOn, due_on AS dueOn,
            interval_days AS intervalDays, ease, reps, lapses
     FROM cards ORDER BY rowid`
  );
  const targets = selectBy('courseId', 'SELECT course_id AS courseId, target FROM grade_targets');

  return {
    ofTopic: (id) => ({
      ...progress.get(id),
      notes: notes(id)[0]?.body,
      guide: guides(id).map(({ content }) => JSON.parse(content))[0],
      // Older topic cards could inherit an impossible date from a completion.
      cards: cards(id).map(({ id: cardId, ...card }) => ({
        ...card,
        createdOn: clampDate(card.createdOn),
        dueOn: clampDate(card.dueOn),
        reviews: reviews(cardId).map((review) => ({ ...review, reviewedOn: clampDate(review.reviewedOn) })),
      })),
    }),
    target: (courseId) => targets(courseId)[0]?.target ?? null,
    grades: selectBy(
      'courseId',
      `SELECT course_id AS courseId, name, weight, score, max_score AS maxScore
       FROM grades ORDER BY position`
    ),
    sessions: selectBy(
      'courseId',
      `SELECT course_id AS courseId, concept_id AS conceptId, started_at AS startedAt,
              studied_on AS studiedOn, seconds
       FROM sessions ORDER BY rowid`
    ),
  };
}

function readTodos() {
  return select(
    `SELECT id, title, due_on AS dueOn, due_time AS dueTime, course_id AS courseId,
            done_on AS doneOn, created_at AS createdAt
     FROM todos ORDER BY rowid`
  );
}

function describeCourse(course, study) {
  // Topic ids are not in the file, so study time says where its topic is instead.
  const places = new Map(
    course.modules.flatMap((mod, m) => mod.concepts.map(({ id }, c) => [id, [m, c]]))
  );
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
        ...study.ofTopic(id),
      })),
    })),
    grades: { target: study.target(course.id), items: study.grades(course.id) },
    sessions: study.sessions(course.id).map(({ conceptId, ...session }) => ({
      ...session,
      topic: places.get(conceptId) ?? null,
    })),
  };
}

// ── writing ──────────────────────────────────────────────────────────────────

function replaceEverything({ preferences, courses, todos = [], sessions = [] }) {
  transaction(() => {
    emptyTables();
    if (preferences) savePreferences(preferences);
    courses.forEach(insertCourse);
    todos.forEach(insertTodo);
    for (const session of sessions) insertSession(session, { courseId: null, conceptId: null });
  });
}

// Adds courses and to-dos to what is stored; the caller plans the courses afterwards.
function addCourses(courses, todos = []) {
  transaction(() => {
    courses.forEach(insertCourse);
    todos.forEach(insertTodo);
  });
}

function insertCourse({ modules, grades, sessions = [], ...course }) {
  const saved = createCourse({
    ...course,
    modules: modules.map(({ name, concepts, assessments }) => ({
      name,
      concepts,
      assessmentDates: assessments,
    })),
  });
  // Concepts get new ids, in the same order as in the file.
  const conceptIds = saved.modules.map((mod) => mod.concepts.map(({ id }) => id));
  modules.forEach((mod, m) => mod.concepts.forEach((concept, c) => insertStudy(conceptIds[m][c], concept)));
  if (grades) insertGrades(course.id, grades);
  for (const { topic, ...session } of sessions) {
    insertSession(session, { courseId: course.id, conceptId: topic ? conceptIds[topic[0]][topic[1]] : null });
  }
}

// The progress, notes, guide and recall cards of one topic. The file doesn't say when the
// notes and guide were written, so they count as written now.
function insertStudy(conceptId, { planned, finished, notes, guide, cards = [] }) {
  const db = getDb();
  const now = new Date().toISOString();
  addProgress(conceptId, { planned, finished });
  if (notes) {
    db.prepare('INSERT INTO topic_notes (concept_id, body, updated_at) VALUES (?, ?, ?)').run(
      conceptId,
      notes,
      now
    );
  }
  if (guide) {
    db.prepare('INSERT INTO topic_guides (concept_id, content, created_at) VALUES (?, ?, ?)').run(
      conceptId,
      JSON.stringify(guide),
      now
    );
  }
  for (const card of cards) insertCard(conceptId, card);
}

function insertCard(conceptId, { reviews = [], ...card }) {
  const db = getDb();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO cards (id, concept_id, kind, front, back, created_on, due_on, interval_days, ease, reps, lapses)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    conceptId,
    card.kind,
    card.front,
    card.back,
    card.createdOn,
    card.dueOn,
    card.intervalDays,
    card.ease,
    card.reps,
    card.lapses
  );
  const insert = db.prepare('INSERT INTO reviews (card_id, reviewed_on, rating) VALUES (?, ?, ?)');
  for (const { reviewedOn, rating } of reviews) insert.run(id, reviewedOn, rating);
}

function insertGrades(courseId, { target, items }) {
  const db = getDb();
  if (target !== null) {
    db.prepare('INSERT INTO grade_targets (course_id, target) VALUES (?, ?)').run(courseId, target);
  }
  const insert = db.prepare(
    'INSERT INTO grades (id, course_id, position, name, weight, score, max_score) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  items.forEach(({ name, weight, score, maxScore }, position) =>
    insert.run(crypto.randomUUID(), courseId, position, name, weight, score, maxScore)
  );
}

function insertSession({ startedAt, studiedOn, seconds }, { courseId, conceptId }) {
  getDb()
    .prepare(
      'INSERT INTO sessions (id, course_id, concept_id, started_at, studied_on, seconds) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(crypto.randomUUID(), courseId, conceptId, startedAt, studiedOn, seconds);
}

// Deleting a course keeps its to-dos, so adding the course again can find them still here.
// They get their course back instead of appearing twice.
function insertTodo({ id, title, dueOn, dueTime, courseId, doneOn, createdAt }) {
  getDb()
    .prepare(
      `INSERT INTO todos (id, course_id, title, due_on, due_time, done_on, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET course_id = excluded.course_id WHERE todos.course_id IS NULL`
    )
    .run(id ?? crypto.randomUUID(), courseId, title, dueOn, dueTime, doneOn, createdAt);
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
