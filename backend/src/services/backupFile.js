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

function buildBackup({ preferences, courses }, exportedAt) {
  return {
    app: APP,
    formatVersion: FORMAT_VERSION,
    exportedAt,
    preferences,
    courses: courses.map((course) => ({
      ...course,
      modules: course.modules.map((mod) => ({ ...mod, concepts: mod.concepts.map(withRealDates) })),
    })),
  };
}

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

  const seenIds = new Set();
  return {
    exportedAt: isText(file.exportedAt) ? file.exportedAt : null,
    preferences: parsePreferences(file.preferences),
    courses: file.courses.map((course, i) => parseCourse(course, i, seenIds)),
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

  return {
    id: course.id,
    name: course.name,
    mode: course.mode ?? null,
    createdAt: course.createdAt ?? null,
    confirmedAt: course.confirmedAt ?? null,
    files: parseFiles(course.files, check),
    modules: course.modules.map((mod) => parseModule(mod, check)),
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

  if (planned) {
    check(isValidDate(planned.date) && isPosition(planned.position), `"${name}" has a bad planned date`);
    return { name, difficulty, planned: { date: planned.date, position: planned.position } };
  }
  if (finished) {
    const { plannedOn, position, finishedOn } = finished;
    check(
      isValidDate(plannedOn) && isPosition(position) && isValidDate(finishedOn),
      `"${name}" has a bad finished date`
    );
    return { name, difficulty, finished: { plannedOn, position, finishedOn } };
  }
  return { name, difficulty };
}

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

module.exports = { FORMAT_VERSION, buildBackup, parseBackup, summarizeBackup };
