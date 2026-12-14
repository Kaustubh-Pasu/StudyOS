const fs = require('fs');
const path = require('path');
const { coursesDir, prefsFilePath, schedulePath, isValidCourseId } = require('../lib/paths');
const { isValidDate } = require('../lib/dates');
const { createCourse } = require('./courses');
const { savePreferences } = require('./preferences');
const { replacePlan, completeConcept } = require('./plan');

// One-time import of the data files StudyOS used before it had a database.
// Runs inside the transaction that creates the schema, after every migration, so a
// bad file rolls everything back and the next start tries again. The old files are
// only ever read, never changed.

function importJson() {
  const courses = importCourses();
  importPreferences();
  importSchedule(courses);
}

// ── reading files ────────────────────────────────────────────────────────────

// Returns the parsed file, or undefined when it does not exist. Any other
// problem is reported with the file name.
function readJsonFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return undefined;
    throw new Error(`Could not read ${path.basename(file)}: ${err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Could not parse ${path.basename(file)}: ${err.message}`);
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ── courses ──────────────────────────────────────────────────────────────────

// Returns { [courseId]: [{ id, name }] } with concepts in course order.
function importCourses() {
  const dir = coursesDir();
  if (!fs.existsSync(dir)) return {};

  const imported = Object.create(null);
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  for (const fileName of files) {
    const data = readJsonFile(path.join(dir, fileName));
    if (!isPlainObject(data) || !Array.isArray(data.modules)) {
      throw new Error(`Could not import ${fileName}: it has no modules list`);
    }
    // Routes reject ids outside isValidCourseId, so an imported course must use a safe one.
    const id = [data.id, path.basename(fileName, '.json')].find(isValidCourseId);
    if (!id) throw new Error(`Could not import ${fileName}: it has no usable course id`);

    let course;
    try {
      course = createCourse({
        id,
        name: data.name,
        createdAt: data.createdAt,
        confirmedAt: data.confirmedAt,
        modules: data.modules,
      });
    } catch (err) {
      throw new Error(`Could not import ${fileName}: ${err.message}`);
    }
    imported[id] = course.modules.flatMap((mod) => mod.concepts.map((c) => ({ id: c.id, name: c.name })));
  }
  return imported;
}

// ── preferences ──────────────────────────────────────────────────────────────

function importPreferences() {
  const data = readJsonFile(prefsFilePath());
  if (data === undefined) return;

  const { availableDays, dailyHours, courseModes } = data ?? {};
  const usable =
    Array.isArray(availableDays) &&
    availableDays.length > 0 &&
    availableDays.every((day) => typeof day === 'string') &&
    Number.isFinite(dailyHours) &&
    dailyHours > 0 &&
    (courseModes === undefined || isPlainObject(courseModes));
  if (!usable) throw new Error('Could not import preferences.json: it has unusable values');

  savePreferences({ availableDays, dailyHours, courseModes });
}

// ── schedule ─────────────────────────────────────────────────────────────────

function importSchedule(courses) {
  const data = readJsonFile(schedulePath());
  if (data === undefined) return;
  if (!isPlainObject(data)) throw new Error('Could not import schedule.json: it is not an object');

  const { entries, finished, skipped } = matchTasks(data, courses);
  replacePlan(entries);
  for (const { conceptId, date } of finished) completeConcept(conceptId, date);

  if (skipped > 0) {
    console.warn(`Import: skipped ${skipped} scheduled task(s) whose course or concept no longer exists.`);
  }
}

// Turns the old day-by-day schedule into plan entries for the concepts that
// still exist. Tasks are matched by course and concept name:
//  - if any task with a name is finished, every concept with that name is
//    finished, and its unfinished tasks are dropped;
//  - otherwise unfinished tasks go to same-named concepts in course order.
// `finished` lists { conceptId, date } where date is the old planned date.
function matchTasks(schedule, courses) {
  const groups = groupTasks(schedule, courses);
  const entries = [];
  const finished = [];
  let skipped = groups.unmatched;

  for (const group of groups.byName.values()) {
    const { concepts, done, pending } = group;
    if (done.length > 0) {
      concepts.forEach((concept, i) => {
        const task = done[Math.min(i, done.length - 1)];
        entries.push({ conceptId: concept.id, date: task.date, position: task.position });
        finished.push({ conceptId: concept.id, date: task.date });
      });
      continue;
    }
    pending.forEach((task, i) => {
      if (i < concepts.length) {
        entries.push({ conceptId: concepts[i].id, date: task.date, position: task.position });
      } else {
        skipped += 1;
      }
    });
  }
  return { entries, finished, skipped };
}

// Groups tasks by course and concept name, in date order. `unmatched` counts
// tasks that cannot be read or whose course or concept is gone.
function groupTasks(schedule, courses) {
  const byName = new Map();
  let unmatched = 0;

  for (const date of Object.keys(schedule).sort()) {
    const tasks = Array.isArray(schedule[date]) ? schedule[date] : [];
    if (!isValidDate(date)) {
      unmatched += tasks.length;
      continue;
    }
    tasks.forEach((task, position) => {
      const concepts = (courses[task?.courseId] ?? []).filter((c) => c.name === task.conceptName);
      if (concepts.length === 0) {
        unmatched += 1;
        return;
      }
      const key = JSON.stringify([task.courseId, task.conceptName]);
      if (!byName.has(key)) byName.set(key, { concepts, done: [], pending: [] });
      byName.get(key)[task.completed === true ? 'done' : 'pending'].push({ date, position });
    });
  }
  return { byName, unmatched };
}

module.exports = { importJson };
