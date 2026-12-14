const { transaction } = require('../db');
const { getCourse, updateModules, addCourseFiles } = require('../db/courses');
const { getFinished } = require('../db/plan');
const { rebuildIfPossible, getWarnings } = require('./planner');
const { outlineVersion, groupDates, checkOutline, needsReplan } = require('./outline');
const { RequestError } = require('../lib/errors');

// Loads a course for the editor and saves what the student changed. The rules
// are in outline.js.

const OUT_OF_DATE =
  'This course was changed somewhere else. Load the latest version and make your changes again.';

function finishedIdsOf(course) {
  const finished = new Set(getFinished().map((f) => f.conceptId));
  return course.modules
    .flatMap((mod) => mod.concepts)
    .map((concept) => concept.id)
    .filter((id) => finished.has(id));
}

// A stored course plus what the editor needs.
function describeCourse(course) {
  return {
    ...course,
    courseId: course.id,
    version: outlineVersion(course),
    dates: groupDates(course),
    finishedIds: finishedIdsOf(course),
  };
}

// Saves the whole outline and updates the plan, or changes nothing.
function saveOutline(courseId, body, today) {
  return transaction(() => {
    const before = getCourse(courseId);
    if (!before) throw new RequestError('Course not found.', 404);
    if (body?.version !== outlineVersion(before)) throw new RequestError(OUT_OF_DATE, 409);

    const { name, modules, newFiles } = checkOutline(before, new Set(finishedIdsOf(before)), body);
    const firstSave = !before.confirmedAt;
    const now = new Date().toISOString();
    const confirmedAt = firstSave ? now : undefined;
    addCourseFiles(courseId, newFiles.map((fileName) => ({ name: fileName, addedAt: now })));
    const after = updateModules(courseId, modules, { name, confirmedAt });

    const plan = firstSave || needsReplan(before, after) ? updatePlan(today) : 'unchanged';
    return { course: describeCourse(after), plan, warnings: getWarnings(today) };
  });
}

// Without study days there is nothing to plan with, but the edit still counts.
function updatePlan(today) {
  return rebuildIfPossible(today) ? 'updated' : 'needs_setup';
}

module.exports = { describeCourse, saveOutline };
