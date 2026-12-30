const path = require('path');
const { transaction } = require('../db');
const { listCourses } = require('../db/courses');
const { getFinished } = require('../db/plan');
const {
  readEverything,
  replaceEverything,
  addCourses,
  clearEverything,
} = require('../db/backup');
const { rebuildIfPossible } = require('./planner');
const { buildBackup, parseBackup, prepareToAdd, summarizeBackup } = require('./backupFile');
const { listDataFiles, removeJsonFiles } = require('../lib/dataFiles');
const { RequestError } = require('../lib/errors');
const { dataDir } = require('../lib/paths');
const { environmentKeyLabels } = require('../lib/settings');

// What a student can do with their own data: see what is stored, take a copy,
// bring one back, and delete it all.

// ── export and import ────────────────────────────────────────────────────────

function exportData(now) {
  return buildBackup(readEverything(), now.toISOString());
}

// Checks a file and describes it. Writes nothing.
function previewImport(file) {
  return summarizeBackup(parseBackup(file), listCourses());
}

// Both modes check the whole file before writing. Returns how many courses were
// written, and whether they have a plan (false: the student must finish setup).
function importData({ mode, file, courseIds, includeFinished, today }) {
  if (mode === 'replace') return replaceAll(parseBackup(file));
  if (mode === 'add') {
    return addChosen(parseBackup(file), courseIds, { includeFinished: includeFinished === true, today });
  }
  throw new RequestError('Choose whether to add courses or replace everything.');
}

// The plan is restored as it was exported, not rebuilt.
function replaceAll(backup) {
  replaceEverything(backup);
  return { courseCount: backup.courses.length, planned: hasFullPlan(backup) };
}

// False when the student still has to finish setup: there are no study days, or
// some unfinished work has no date.
function hasFullPlan({ preferences, courses }) {
  if (courses.length === 0) return true;
  const concepts = courses.flatMap((course) => course.modules).flatMap((mod) => mod.concepts);
  return preferences !== null && concepts.every((concept) => concept.planned || concept.finished);
}

function addChosen(backup, courseIds, { includeFinished, today }) {
  return transaction(() => {
    const courses = chooseCourses(backup, courseIds);
    const chosen = new Set(courseIds);
    addCourses(
      courses.map((course) => prepareToAdd(course, { includeFinished, today })),
      backup.todos?.filter((todo) => chosen.has(todo.courseId))
    );
    return { courseCount: courses.length, planned: rebuildIfPossible(today) };
  });
}

// The preview can be out of date, so stored courses are compared again here.
function chooseCourses(backup, courseIds) {
  if (!Array.isArray(courseIds) || courseIds.length === 0) {
    throw new RequestError('Choose at least one course to add.');
  }
  const chosen = new Set(courseIds);
  const courses = backup.courses.filter((course) => chosen.has(course.id));
  if (courses.length !== chosen.size) {
    throw new RequestError("A chosen course isn't in this file.");
  }
  const stored = new Set(listCourses().map((course) => course.id));
  const duplicate = courses.find((course) => stored.has(course.id));
  if (duplicate) throw new RequestError(`"${duplicate.name}" is already here.`);
  return courses;
}

// ── delete and describe ──────────────────────────────────────────────────────

// Safe to run again if part of it fails.
function deleteEverything() {
  clearEverything();
  const failed = removeJsonFiles();
  if (failed.length > 0) {
    throw new RequestError(
      `Your courses and progress were deleted, but these files could not be removed: ` +
        `${failed.join(', ')}. Try again, or remove them yourself.`,
      500
    );
  }
}

// In Docker the folder is inside the container, which the screen has to explain.
// The Docker image sets STUDYOS_IN_DOCKER.
function describeStorage() {
  const courses = listCourses();
  const modules = courses.flatMap((course) => course.modules);
  return {
    folder: path.resolve(dataDir()),
    inDocker: process.env.STUDYOS_IN_DOCKER === '1',
    files: listDataFiles(),
    counts: {
      courses: courses.length,
      concepts: modules.reduce((sum, mod) => sum + mod.concepts.length, 0),
      finished: getFinished().length,
    },
    environmentKeys: environmentKeyLabels(),
  };
}

module.exports = { exportData, previewImport, importData, deleteEverything, describeStorage };
