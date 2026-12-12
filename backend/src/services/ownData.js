const { transaction } = require('../db');
const { listCourses } = require('../db/courses');
const { getSchedule } = require('../db/plan');
const { readEverything, replaceEverything, addCourses } = require('../db/backup');
const { rebuildIfPossible } = require('./planner');
const { buildBackup, parseBackup, summarizeBackup } = require('./backupFile');
const { RequestError } = require('../lib/errors');

// What a student can do with their own data: take a copy and bring one back.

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
  const courseCount = backup.courses.length;
  return { courseCount, planned: courseCount === 0 || getSchedule() !== null };
}

function addChosen(backup, courseIds, { includeFinished, today }) {
  return transaction(() => {
    const courses = chooseCourses(backup, courseIds);
    addCourses(courses, { includeFinished });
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

module.exports = { exportData, previewImport, importData };
