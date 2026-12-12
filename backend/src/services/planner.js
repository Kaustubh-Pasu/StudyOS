const { transaction } = require('../db');
const { listCourses, deleteCourse } = require('../db/courses');
const { getPreferences, savePreferences } = require('../db/preferences');
const { getPlan, replacePlan, getFinished } = require('../db/plan');
const { buildPlan, findMissed, suggestFix, conceptMinutes } = require('./scheduler');
const { RequestError } = require('../lib/errors');
const { WEEKDAYS } = require('../lib/dates');

const NO_WARNINGS = { assessments: [], fix: null };

// Everything the scheduler needs, read from the database.
function loadInput(today) {
  const finished = getFinished();
  return {
    courses: listCourses(),
    prefs: getPreferences(),
    today,
    finishedIds: new Set(finished.map((f) => f.conceptId)),
    minutesDoneToday: finished
      .filter((f) => f.finishedOn === today)
      .reduce((sum, f) => sum + conceptMinutes(f.difficulty), 0),
  };
}

function requireInput(today) {
  const input = loadInput(today);
  if (!input.prefs) throw new RequestError('No preferences found. Complete setup first.');
  if (input.courses.length === 0) throw new RequestError('No courses found. Upload a syllabus first.');
  if (!input.prefs.availableDays.some((day) => WEEKDAYS.includes(day))) {
    throw new RequestError('Choose at least one study day.');
  }
  return input;
}

// Plans all unfinished work from `today` and saves it in place of the old plan.
// Finished work is never touched. Safe to call inside a larger transaction:
// if anything throws, the old plan stays.
function rebuildPlan(today) {
  return transaction(() => {
    const plan = buildPlan(requireInput(today));
    replacePlan(plan);
    return {
      taskCount: plan.length,
      daysCount: new Set(plan.map((entry) => entry.date)).size,
      warnings: getWarnings(today),
    };
  });
}

// Rebuilds the plan after courses were added or removed. Returns false, leaving
// the plan as it was, when there is nothing to plan or setup isn't finished.
function rebuildIfPossible(today) {
  try {
    rebuildPlan(today);
    return true;
  } catch (err) {
    // Safe to swallow: rebuildPlan throws every RequestError before it
    // writes anything, so this cannot commit a half-built plan.
    if (!(err instanceof RequestError)) throw err;
    return false;
  }
}

// Which upcoming assessments the saved plan cannot cover, and what would fix it.
function getWarnings(today) {
  const input = loadInput(today);
  if (!input.prefs || input.courses.length === 0) return NO_WARNINGS;

  const assessments = findMissed({ ...input, plan: getPlan() });
  const fix = assessments.length > 0 ? suggestFix(input) : null;
  return { assessments, fix };
}

// Applies a reschedule the user asked for: saves changed preferences (if any),
// rebuilds the plan, and describes what changed. All or nothing: if the plan
// cannot be built, the preferences are not saved either. Reads the plan only
// now, so work finished while the AI was answering is kept.
function reschedule(preferenceUpdates, today) {
  return transaction(() => {
    const oldTotal = getPlan().length;
    if (preferenceUpdates) {
      savePreferences({ ...preferenceUpdates, courseModes: preferenceUpdates.courseModes ?? {} });
    }
    const { warnings } = rebuildPlan(today);
    const dates = getPlan().map((entry) => entry.date);
    const newRange = dates.length > 0 ? { start: dates[0], end: dates[dates.length - 1] } : null;
    return { diff: { oldTotal, newTotal: dates.length, newRange }, warnings };
  });
}

// Deletes a course and replans what is left. Returns false when there is no such
// course. If the rest cannot be planned (no preferences, no study day), the
// delete still stands and the remaining plan is left as it was.
function removeCourse(courseId, today) {
  return transaction(() => {
    if (!deleteCourse(courseId)) return false;
    rebuildIfPossible(today);
    return true;
  });
}

module.exports = { rebuildPlan, rebuildIfPossible, getWarnings, reschedule, removeCourse };
