const { RequestError } = require('../lib/errors');
const { isValidDate, clampDate } = require('../lib/dates');
const { isValidCourseId } = require('../lib/paths');

// The export file: building it, checking one a student picked, and summarising
// it. Pure: no I/O and no clock. Anything the database can hold must pass the
// checks here, or StudyOS would refuse a file it exported itself.

const APP = 'studyos';

// The version of the file's layout, separate from the database schema version.
const FORMAT_VERSION = 1;

const NOT_AN_EXPORT = "This isn't a StudyOS export.";

// ── building ─────────────────────────────────────────────────────────────────

function buildBackup({ preferences, courses, todos, sessions }, exportedAt) {
  return {
    app: APP,
    formatVersion: FORMAT_VERSION,
    exportedAt,
    preferences,
    courses: courses.map(({ grades, sessions: studied, ...course }) => ({
      ...course,
      modules: course.modules.map((mod) => ({ ...mod, concepts: mod.concepts.map(buildConcept) })),
      ...withoutEmpty({ grades: gradesOrNull(grades), sessions: studied }),
    })),
    ...withoutEmpty({ todos, sessions }),
  };
}

function buildConcept({ notes, guide, cards, ...concept }) {
  return { ...withRealDates(concept), ...withoutEmpty({ notes, guide, cards }) };
}

// Fields that were added after the first exports are left out when there is nothing in
// them, so a missing one always means "none".
function withoutEmpty(fields) {
  const isEmpty = (value) => value === undefined || value === null || value.length === 0;
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => !isEmpty(value)));
}

const gradesOrNull = (grades) =>
  grades && (grades.target !== null || grades.items.length > 0) ? grades : null;

// Early versions could store a date such as 2026-02-30 from a damaged
// schedule.json. Importing refuses those, so they are corrected here.
function withRealDates({ planned, finished, ...concept }) {
  if (planned) concept.planned = { ...planned, date: clampDate(planned.date) };
  if (finished) {
    concept.finished = {
      ...finished,
      plannedOn: clampDate(finished.plannedOn),
      finishedOn: clampDate(finished.finishedOn),
    };
  }
  return concept;
}

// ── checking ─────────────────────────────────────────────────────────────────

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === 'string';
const isTextOrMissing = (value) => value === undefined || value === null || isText(value);
const isPosition = (value) => Number.isSafeInteger(value) && value >= 0;
const isNumberFrom = (value, lowest) => Number.isFinite(value) && value >= lowest;
const isDateOrMissing = (value) => value === undefined || value === null || isValidDate(value);
const isListOf = (value, isItem) => Array.isArray(value) && value.every(isItem);
// Characters as a person counts them: an emoji is one.
const isTextUpTo = (value, longest) => isText(value) && value !== '' && [...value].length <= longest;

const MAX_NOTES = 50000;
const MAX_CARD_SIDE = 2000;
const MAX_TITLE = 300;
const MAX_SESSION_SECONDS = 12 * 60 * 60;
const MAX_INTERVAL_DAYS = 365;
const START_EASE = 2.5;
const MIN_EASE = 1.3;
const RATINGS = ['again', 'hard', 'good', 'easy'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function requireThat(condition, message) {
  if (!condition) throw new RequestError(message);
}

// Returns only the known fields of a checked file, or throws a RequestError
// that says what is wrong and in which course.
function parseBackup(file) {
  requireThat(isObject(file) && file.app === APP, NOT_AN_EXPORT);
  requireThat(Number.isInteger(file.formatVersion) && file.formatVersion >= 1, NOT_AN_EXPORT);
  requireThat(
    file.formatVersion <= FORMAT_VERSION,
    'This file was exported by a newer version of StudyOS. Update StudyOS to import it.'
  );
  requireThat(Array.isArray(file.courses), 'This file has no list of courses.');

  const courseIds = new Set();
  return {
    exportedAt: isText(file.exportedAt) ? file.exportedAt : null,
    preferences: parsePreferences(file.preferences),
    courses: file.courses.map((course, i) => parseCourse(course, i, courseIds)),
    ...withoutEmpty({
      todos: parseTodos(file.todos, courseIds),
      sessions: parseOwnSessions(file.sessions),
    }),
  };
}

function parsePreferences(preferences) {
  if (preferences === undefined || preferences === null) return null;
  const { availableDays, dailyHours } = preferences;
  requireThat(
    Array.isArray(availableDays) &&
      availableDays.length > 0 &&
      availableDays.every(isText) &&
      Number.isFinite(dailyHours) &&
      dailyHours > 0,
    "This file's study days or hours can't be used."
  );
  return { availableDays, dailyHours };
}

function parseCourse(course, index, seenIds) {
  requireThat(isObject(course) && isText(course.name), `Course ${index + 1} in this file has no name.`);
  const check = (condition, problem) =>
    requireThat(condition, `"${course.name}" in this file can't be used: ${problem}.`);

  check(isValidCourseId(course.id), 'its id is not valid');
  check(!seenIds.has(course.id), 'another course has the same id');
  seenIds.add(course.id);
  check(
    [course.mode, course.createdAt, course.confirmedAt].every(isTextOrMissing),
    'its details are not text'
  );
  check(Array.isArray(course.modules), 'it has no list of modules');

  const modules = course.modules.map((mod) => parseModule(mod, check));
  return {
    id: course.id,
    name: course.name,
    mode: course.mode ?? null,
    createdAt: course.createdAt ?? null,
    confirmedAt: course.confirmedAt ?? null,
    files: parseFiles(course.files, check),
    modules,
    ...withoutEmpty({
      grades: parseGrades(course.grades, check),
      sessions: parseCourseSessions(course.sessions, modules, check),
    }),
  };
}

// Exports made before StudyOS kept file names have no list.
function parseFiles(files, check) {
  const list = files ?? [];
  check(
    Array.isArray(list) && list.every((f) => isObject(f) && isText(f.name) && isText(f.addedAt)),
    'its list of files is not valid'
  );
  return list.map(({ name, addedAt }) => ({ name, addedAt }));
}

function parseModule(mod, check) {
  check(isObject(mod) && isText(mod.name), 'a module has no name');
  check(Array.isArray(mod.assessments), `module "${mod.name}" has no list of assessments`);
  check(Array.isArray(mod.concepts), `module "${mod.name}" has no list of topics`);
  return {
    name: mod.name,
    assessments: mod.assessments.map((assessment) => parseAssessment(assessment, check)),
    concepts: mod.concepts.map((concept) => parseConcept(concept, check)),
  };
}

// Dates are not checked: a syllabus can say "TBD", and the planner ignores it.
function parseAssessment(assessment, check) {
  check(
    isObject(assessment) &&
      [assessment.type, assessment.date, assessment.description].every(isTextOrMissing),
    'an assessment is not valid'
  );
  return {
    type: assessment.type ?? null,
    date: assessment.date ?? null,
    description: assessment.description ?? null,
  };
}

function parseConcept(concept, check) {
  check(isObject(concept) && isText(concept.name), 'a topic has no name');
  const { name, difficulty, planned, finished } = concept;
  check(
    Number.isInteger(difficulty) && difficulty >= 1 && difficulty <= 5,
    `"${name}" needs a difficulty from 1 to 5`
  );
  check(!planned || !finished, `"${name}" is both planned and finished`);
  const study = parseStudy(concept, check);

  if (planned) {
    check(isValidDate(planned.date) && isPosition(planned.position), `"${name}" has a bad planned date`);
    return { name, difficulty, planned: { date: planned.date, position: planned.position }, ...study };
  }
  if (finished) {
    const { plannedOn, position, finishedOn } = finished;
    check(
      isValidDate(plannedOn) && isPosition(position) && isValidDate(finishedOn),
      `"${name}" has a bad finished date`
    );
    return { name, difficulty, finished: { plannedOn, position, finishedOn }, ...study };
  }
  return { name, difficulty, ...study };
}

// ── checking what was added after the first exports ──────────────────────────
// Each of these is optional: older exports don't have them.

function parseStudy({ name, notes, guide, cards }, check) {
  check(!notes || isTextUpTo(notes, MAX_NOTES), `the notes of "${name}" are not valid`);
  return withoutEmpty({
    notes,
    guide: guide ? parseGuide(guide, name, check) : null,
    cards: parseCards(cards ?? [], name, check),
  });
}

function parseGuide(guide, name, check) {
  const isQuestion = (item) => isObject(item) && isText(item.question) && isText(item.answer);
  check(
    isObject(guide) &&
      isText(guide.summary) &&
      isTextOrMissing(guide.example) &&
      isListOf(guide.keyIdeas, isText) &&
      isListOf(guide.mistakes, isText) &&
      isListOf(guide.questions, isQuestion),
    `the guide of "${name}" is not valid`
  );
  const { summary, keyIdeas, example, mistakes, questions } = guide;
  return {
    summary,
    keyIdeas,
    example: example ?? '',
    mistakes,
    questions: questions.map(({ question, answer }) => ({ question, answer })),
  };
}

function parseCards(cards, name, check) {
  check(Array.isArray(cards), `the recall cards of "${name}" are not a list`);
  const parsed = cards.map((card) => parseCard(card, name, check));
  check(
    parsed.filter((card) => card.kind === 'topic').length <= 1,
    `"${name}" has more than one recall card for the whole topic`
  );
  return parsed;
}

function parseCard(card, name, check) {
  check(isObject(card) && hasCardText(card), `a recall card of "${name}" is not valid`);
  const { kind, front, back, createdOn, dueOn, intervalDays, ease, reps, lapses } = card;
  check(
    isValidDate(createdOn) &&
      isValidDate(dueOn) &&
      isPosition(intervalDays) &&
      intervalDays <= MAX_INTERVAL_DAYS &&
      isNumberFrom(ease, MIN_EASE) &&
      isPosition(reps) &&
      isPosition(lapses),
    `a recall card of "${name}" has a bad schedule`
  );
  const reviews = card.reviews ?? [];
  check(
    isListOf(reviews, (r) => isObject(r) && isValidDate(r.reviewedOn) && RATINGS.includes(r.rating)),
    `a recall card of "${name}" has a bad review`
  );
  return {
    kind,
    front,
    back,
    createdOn,
    dueOn,
    intervalDays,
    ease,
    reps,
    lapses,
    reviews: reviews.map(({ reviewedOn, rating }) => ({ reviewedOn, rating })),
  };
}

// StudyOS writes the front of a topic's own card from its name, which can have any length.
function hasCardText({ kind, front, back }) {
  if (kind === 'topic') return isText(front) && front !== '' && isText(back);
  return kind === 'card' && isTextUpTo(front, MAX_CARD_SIDE) && isTextUpTo(back, MAX_CARD_SIDE);
}

function parseGrades(grades, check) {
  if (grades === undefined || grades === null) return null;
  check(isObject(grades) && Array.isArray(grades.items ?? []), 'its grades are not valid');
  const target = grades.target ?? null;
  check(
    target === null || (isNumberFrom(target, 0) && target <= 100),
    'its target grade is not valid'
  );
  const items = (grades.items ?? []).map((item) => parseGradeItem(item, check));
  return gradesOrNull({ target, items });
}

function parseGradeItem(item, check) {
  check(isObject(item) && isText(item.name), 'a grade has no name');
  const { name, weight, maxScore } = item;
  check(name.length <= 200, 'a grade name is too long');
  const score = item.score ?? null;
  check(
    isNumberFrom(weight, 0) &&
      weight <= 100 &&
      (score === null || isNumberFrom(score, 0)) &&
      isNumberFrom(maxScore, 0) &&
      maxScore > 0,
    `the grade "${name}" has a bad weight or score`
  );
  return { name, weight, score, maxScore };
}

// `topic` is [module index, topic index], or null when the time was for the whole course.
function parseCourseSessions(sessions, modules, check) {
  return parseSessions(sessions, check).map((session, i) => {
    const topic = sessions[i].topic ?? null;
    check(
      topic === null ||
        (isListOf(topic, isPosition) &&
          topic.length === 2 &&
          modules[topic[0]]?.concepts[topic[1]] !== undefined),
      "a study session is for a topic that isn't there"
    );
    return { ...session, topic };
  });
}

function parseOwnSessions(sessions) {
  return parseSessions(sessions, (condition, problem) =>
    requireThat(condition, `The study time in this file can't be used: ${problem}.`)
  );
}

function parseSessions(sessions, check) {
  check(Array.isArray(sessions ?? []), 'its study sessions are not a list');
  return (sessions ?? []).map((session) => {
    check(
      isObject(session) &&
        isText(session.startedAt) &&
        !Number.isNaN(Date.parse(session.startedAt)) &&
        isValidDate(session.studiedOn) &&
        isPosition(session.seconds) &&
        session.seconds >= 1 &&
        session.seconds <= MAX_SESSION_SECONDS,
      'a study session has a bad date or length'
    );
    const { startedAt, studiedOn, seconds } = session;
    return { startedAt, studiedOn, seconds };
  });
}

function parseTodos(todos, courseIds) {
  requireThat(Array.isArray(todos ?? []), "This file's to-dos are not a list.");
  const seenIds = new Set();
  return (todos ?? []).map((todo, i) => parseTodo(todo, i, { courseIds, seenIds }));
}

function parseTodo(todo, index, { courseIds, seenIds }) {
  requireThat(
    isObject(todo) && isTextUpTo(todo.title, MAX_TITLE),
    `To-do ${index + 1} in this file needs a title of 1 to ${MAX_TITLE} characters.`
  );
  const check = (condition, problem) =>
    requireThat(condition, `The to-do "${todo.title}" in this file can't be used: ${problem}.`);

  const { id, title, dueOn, dueTime, courseId, doneOn, createdAt } = todo;
  if (id !== undefined && id !== null) {
    // Ids of to-dos are used in addresses, like those of courses.
    check(isValidCourseId(id), 'its id is not valid');
    check(!seenIds.has(id), 'another to-do has the same id');
    seenIds.add(id);
  }
  check(isDateOrMissing(dueOn) && isDateOrMissing(doneOn), 'it has a bad date');
  check(!dueTime || (dueOn && TIME_PATTERN.test(dueTime)), 'it has a bad time');
  check(!courseId || courseIds.has(courseId), "its course isn't in the file");
  check(isText(createdAt), "it doesn't say when it was added");
  return {
    ...withoutEmpty({ id }),
    title,
    dueOn: dueOn ?? null,
    dueTime: dueTime || null,
    courseId: courseId || null,
    doneOn: doneOn ?? null,
    createdAt,
  };
}

// ── adding to what is stored ─────────────────────────────────────────────────

// A course of a checked file, ready to be added. Its planned dates go, because everything
// is planned again. Without `includeFinished` the student's learning history goes too:
// what is left is for somebody who hasn't started, with every recall card new.
function prepareToAdd(course, { includeFinished, today }) {
  const prepareConcept = ({ planned, finished, cards = [], ...concept }) =>
    includeFinished
      ? { ...concept, finished, cards }
      : { ...concept, cards: cards.filter(({ kind }) => kind === 'card').map((card) => asNew(card, today)) };
  return {
    ...course,
    modules: course.modules.map((mod) => ({ ...mod, concepts: mod.concepts.map(prepareConcept) })),
    sessions: includeFinished ? course.sessions : [],
  };
}

const asNew = ({ kind, front, back }, today) => ({
  kind,
  front,
  back,
  createdOn: today,
  dueOn: today,
  intervalDays: 0,
  ease: START_EASE,
  reps: 0,
  lapses: 0,
  reviews: [],
});

// ── summarising ──────────────────────────────────────────────────────────────

const normalizeName = (name) => name.trim().toLowerCase();

// What the student sees before choosing: each course in the file, and whether
// it is already stored (`existingCourses` need only id and name).
function summarizeBackup({ exportedAt, preferences, courses }, existingCourses) {
  const ids = new Set(existingCourses.map((course) => course.id));
  const names = new Set(existingCourses.map((course) => normalizeName(course.name)));

  function statusOf(course) {
    if (ids.has(course.id)) return 'already_here';
    return names.has(normalizeName(course.name)) ? 'same_name' : 'new';
  }

  return {
    exportedAt,
    hasPreferences: preferences !== null,
    courses: courses.map((course) => {
      const concepts = course.modules.flatMap((mod) => mod.concepts);
      return {
        id: course.id,
        name: course.name,
        conceptCount: concepts.length,
        finishedCount: concepts.filter((concept) => concept.finished).length,
        status: statusOf(course),
      };
    }),
  };
}

module.exports = { FORMAT_VERSION, buildBackup, parseBackup, prepareToAdd, summarizeBackup };
