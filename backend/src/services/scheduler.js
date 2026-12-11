const { randomUUID } = require('crypto');
const { isValidDate, addDays, weekdayName } = require('../lib/dates');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Minutes required to study a concept, scaled by difficulty (1–5).
function conceptMinutes(difficulty) {
  return difficulty * 30; // 30 min / difficulty point
}

// Return the nearest future assessment date from an assessmentDates array,
// or null if there are none with a parseable date.
function nearestDeadline(assessmentDates, today) {
  if (!Array.isArray(assessmentDates)) return null;
  const todayMs = today.getTime();
  const futureDates = assessmentDates
    .filter((a) => a.date)
    .map((a) => new Date(a.date + 'T12:00:00'))
    .filter((d) => !isNaN(d) && d.getTime() > todayMs)
    .sort((a, b) => a - b);
  return futureDates[0] ?? null;
}

// Format a Date as YYYY-MM-DD without timezone drift.
function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Build the set of "already completed" concept keys from a previous schedule,
// so a regenerate doesn't wipe out and re-schedule finished work.
function completedKeysFrom(prevSchedule) {
  const keys = new Set();
  if (!prevSchedule) return keys;
  for (const tasks of Object.values(prevSchedule)) {
    for (const t of tasks) {
      if (t.completed) {
        keys.add(`${t.courseId}::${t.conceptName}`);
      }
    }
  }
  return keys;
}

/**
 * Generate a day-keyed study schedule.
 *
 * @param {Object[]} courses      Array of course JSON objects (from data/courses/).
 * @param {Object}   prefs        Preferences JSON: { availableDays, dailyHours, courseModes }.
 * @param {string}   todayStr     Today's date as YYYY-MM-DD.
 * @param {Object|null} [prevSchedule] Previous schedule (day-keyed), if any. Concepts
 *   marked `completed: true` anywhere in it are treated as finished and are not
 *   re-scheduled. Pass null/omit for a first-time generation (schedules everything).
 * @returns {Object} Schedule keyed by YYYY-MM-DD date string.
 */
function generateSchedule(courses, prefs, todayStr, prevSchedule = null) {
  const today = new Date(todayStr + 'T12:00:00');
  const availableDays = new Set(prefs.availableDays || []);
  const dailyMinutes = (prefs.dailyHours || 2) * 60;
  const courseModes = prefs.courseModes || {};

  // Completed work is matched by `${courseId}::${conceptName}` — schedule entries
  // don't carry a stable concept id back to the source course, so name is what we
  // have. Tradeoff: two concepts with the identical name within the SAME course
  // collapse into one key, so completing one marks both as done. Acceptable here
  // since course syllabi aren't expected to repeat a concept name within a course.
  const completedKeys = completedKeysFrom(prevSchedule);

  // 1. Flatten all concepts with scheduling metadata, skipping completed ones.
  const allTasks = [];
  for (const course of courses) {
    for (let mi = 0; mi < course.modules.length; mi++) {
      const mod = course.modules[mi];
      const deadline = nearestDeadline(mod.assessmentDates, today);
      for (const concept of mod.concepts) {
        if (completedKeys.has(`${course.id}::${concept.name}`)) continue;
        allTasks.push({
          id: randomUUID(),
          conceptName: concept.name,
          courseName: course.name,
          courseId: course.id,
          difficulty: concept.difficulty || 3,
          moduleIndex: mi,
          moduleDeadline: deadline, // Date | null
          mode: courseModes[course.id] || 'on-pace',
          completed: false,
        });
      }
    }
  }

  if (allTasks.length === 0) return {};

  // 2. Sort by priority: deadline proximity → module order → difficulty.
  allTasks.sort((a, b) => {
    const aD = a.moduleDeadline;
    const bD = b.moduleDeadline;
    if (aD && bD && aD.getTime() !== bD.getTime()) return aD - bD;
    if (aD && !bD) return -1;
    if (!aD && bD) return 1;
    if (a.courseId === b.courseId) return a.moduleIndex - b.moduleIndex;
    return b.difficulty - a.difficulty;
  });

  // 3. Determine scheduling window: at least 90 days, extended to last deadline + 14 days
  //    if that falls further in the future (covers full-semester courses uploaded in summer).
  const deadlines = allTasks.filter((t) => t.moduleDeadline).map((t) => t.moduleDeadline);
  const lastDeadline = deadlines.length > 0 ? deadlines.reduce((m, d) => (d > m ? d : m)) : today;
  const windowEnd90 = new Date(today);
  windowEnd90.setDate(windowEnd90.getDate() + 90);
  const windowEndDeadline = new Date(lastDeadline);
  windowEndDeadline.setDate(windowEndDeadline.getDate() + 14);
  const windowEnd = windowEndDeadline > windowEnd90 ? windowEndDeadline : windowEnd90;

  // 4. Greedily assign tasks to available days.
  const schedule = {};
  let taskIdx = 0;
  const cursor = new Date(today);

  while (taskIdx < allTasks.length && cursor <= windowEnd) {
    const dayName = DAY_NAMES[cursor.getDay()];
    if (availableDays.has(dayName)) {
      const dateStr = toDateStr(cursor);
      let minutesUsed = 0;
      const dayTasks = [];

      while (taskIdx < allTasks.length) {
        const t = allTasks[taskIdx];
        const duration = conceptMinutes(t.difficulty);
        // Always schedule at least one concept per day even if it alone exceeds the
        // daily budget — otherwise a hard concept (difficulty ≥ 3 at 1 hr/day) would
        // stall the entire remaining schedule by blocking every future available day.
        if (minutesUsed > 0 && minutesUsed + duration > dailyMinutes) break;
        const { moduleIndex, moduleDeadline, mode, ...taskData } = t;
        dayTasks.push(taskData);
        minutesUsed += duration;
        taskIdx++;
      }

      if (dayTasks.length > 0) {
        schedule[dateStr] = dayTasks;
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return schedule;
}

// ---------------------------------------------------------------------------
// Deadline-aware planning (pure: no I/O, no clock, no randomness).
//
// Input shape shared by buildPlan and suggestFix:
//   { courses, prefs: { availableDays, dailyHours }, today, finishedIds: Set,
//     minutesDoneToday }
// A plan is [{ conceptId, date, position }], ordered by date then position.
// ---------------------------------------------------------------------------

const DEFAULT_DAILY_HOURS = 2;
const DEFAULT_DIFFICULTY = 3;
const AHEAD_LEAD_DAYS = 7;
const HOURS_STEP = 0.5;
const MAX_DAILY_HOURS = 12;

function positiveOr(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeInput({ courses, prefs, today, finishedIds, minutesDoneToday }) {
  const safePrefs = prefs || {};
  const weekdays = new Set(DAY_NAMES);
  const availableDays = new Set((safePrefs.availableDays || []).filter((d) => weekdays.has(d)));
  const dailyHours = positiveOr(safePrefs.dailyHours, DEFAULT_DAILY_HOURS);
  return {
    courses: courses || [],
    today,
    finishedIds: finishedIds || new Set(),
    availableDays,
    dailyHours,
    dailyMinutes: dailyHours * 60,
    minutesDoneToday: Number.isFinite(minutesDoneToday) && minutesDoneToday > 0 ? minutesDoneToday : 0,
  };
}

// A module's valid assessment dates, ascending. Anything unparseable is undated.
function validAssessmentDates(mod) {
  return (mod.assessmentDates || [])
    .map((a) => a && a.date)
    .filter(isValidDate)
    .sort();
}

// One entry per unfinished concept, carrying what ordering needs.
function collectTasks({ courses, finishedIds }) {
  const tasks = [];
  courses.forEach((course, courseOrder) => {
    (course.modules || []).forEach((mod, modulePos) => {
      const dates = validAssessmentDates(mod);
      (mod.concepts || []).forEach((concept, conceptPos) => {
        if (finishedIds.has(concept.id)) return;
        const difficulty = positiveOr(concept.difficulty, DEFAULT_DIFFICULTY);
        tasks.push({
          conceptId: concept.id,
          courseOrder,
          modulePos,
          conceptPos,
          difficulty,
          minutes: conceptMinutes(difficulty),
          dates,
          isAheadCourse: course.mode === 'ahead',
          deadline: null,
        });
      });
    });
  });
  return tasks;
}

// The module's next assessment strictly after `day`, pulled earlier for "ahead".
function deadlineOn(day, dates, aimEarly) {
  const next = dates.find((d) => d > day);
  if (next === undefined) return null;
  return aimEarly ? addDays(next, -AHEAD_LEAD_DAYS) : next;
}

function compareTasks(a, b) {
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }
  return (
    a.modulePos - b.modulePos ||
    b.difficulty - a.difficulty ||
    a.courseOrder - b.courseOrder ||
    a.conceptPos - b.conceptPos
  );
}

// Re-rank the not-yet-placed tasks for `day`. Deadlines are computed once per module.
function rankTasks(tasks, day, useAhead) {
  const byModule = new Map();
  for (const task of tasks) {
    if (!byModule.has(task.dates)) byModule.set(task.dates, new Map());
    const perMode = byModule.get(task.dates);
    const aimEarly = useAhead && task.isAheadCourse;
    if (!perMode.has(aimEarly)) perMode.set(aimEarly, deadlineOn(day, task.dates, aimEarly));
    task.deadline = perMode.get(aimEarly);
  }
  return tasks.sort(compareTasks);
}

// Every distinct assessment date; a day passing one can change a deadline.
function deadlineChangeDates(tasks) {
  const all = new Set();
  for (const task of tasks) task.dates.forEach((d) => all.add(d));
  return [...all].sort();
}

// Add concepts to `day` from the front of the queue until the next one won't fit.
// A day that is still empty always takes one, so an oversized concept can't stall the plan.
function fillDay(queue, start, day, startMinutes, dailyMinutes, plan) {
  let used = startMinutes;
  let next = start;
  let position = 0;
  while (next < queue.length) {
    const task = queue[next];
    if (used > 0 && used + task.minutes > dailyMinutes) break;
    plan.push({ conceptId: task.conceptId, date: day, position });
    position += 1;
    used += task.minutes;
    next += 1;
  }
  return next;
}

// Place every unfinished concept on an available day, starting today.
function placeConcepts(ctx, useAhead) {
  const plan = [];
  if (ctx.availableDays.size === 0) return plan;

  let queue = collectTasks(ctx);
  const changeDates = deadlineChangeDates(queue);
  let nextChange = 0;
  let needsRank = true;
  let head = 0;

  for (let day = ctx.today; head < queue.length; day = addDays(day, 1)) {
    while (nextChange < changeDates.length && changeDates[nextChange] <= day) {
      nextChange += 1;
      needsRank = true;
    }
    if (!ctx.availableDays.has(weekdayName(day))) continue;
    if (needsRank) {
      queue = rankTasks(queue.slice(head), day, useAhead);
      head = 0;
      needsRank = false;
    }
    const startMinutes = day === ctx.today ? ctx.minutesDoneToday : 0;
    head = fillDay(queue, head, day, startMinutes, ctx.dailyMinutes, plan);
  }
  return plan;
}

function totalMissed(ctx, plan) {
  return findMissed({ ...ctx, plan }).reduce((sum, m) => sum + m.conceptCount, 0);
}

/**
 * Plan every unfinished concept day by day. Within a day, work is ordered by the
 * module's next assessment after that day, so work that missed its assessment
 * can't push back work that still can be on time. If a course is "ahead", the
 * plan aims 7 days early for it, unless that causes more concepts to be missed.
 *
 * @returns {{ conceptId: string, date: string, position: number }[]}
 */
function buildPlan(input) {
  const ctx = normalizeInput(input);
  const onPace = placeConcepts(ctx, false);
  if (!ctx.courses.some((c) => c.mode === 'ahead')) return onPace;
  const ahead = placeConcepts(ctx, true);
  return totalMissed(ctx, ahead) > totalMissed(ctx, onPace) ? onPace : ahead;
}

// The first planned date on or after today for each concept.
function earliestPlannedDates(plan, today) {
  const earliest = new Map();
  for (const { conceptId, date } of plan) {
    if (date < today) continue;
    const seen = earliest.get(conceptId);
    if (seen === undefined || date < seen) earliest.set(conceptId, date);
  }
  return earliest;
}

function compareMissed(a, b) {
  return (
    a.entry.date.localeCompare(b.entry.date) ||
    a.courseOrder - b.courseOrder ||
    a.modulePos - b.modulePos ||
    a.assessmentPos - b.assessmentPos
  );
}

/**
 * For each upcoming assessment, count the module's unfinished concepts that are
 * not planned on a date from today up to the day before it.
 *
 * @returns {{ courseId, courseName, type, date, description, conceptCount }[]}
 *   Ordered by date; assessments with nothing missed are left out.
 */
function findMissed({ courses, finishedIds, plan, today }) {
  const finished = finishedIds || new Set();
  const planned = earliestPlannedDates(plan || [], today);
  const found = [];

  (courses || []).forEach((course, courseOrder) => {
    (course.modules || []).forEach((mod, modulePos) => {
      const unfinished = (mod.concepts || []).filter((c) => !finished.has(c.id));
      (mod.assessmentDates || []).forEach((a, assessmentPos) => {
        if (!a || !isValidDate(a.date) || a.date <= today) return;
        const conceptCount = unfinished.filter((c) => {
          const date = planned.get(c.id);
          return date === undefined || date >= a.date;
        }).length;
        if (conceptCount === 0) return;
        const entry = {
          courseId: course.id,
          courseName: course.name,
          type: a.type,
          date: a.date,
          description: a.description,
          conceptCount,
        };
        found.push({ entry, courseOrder, modulePos, assessmentPos });
      });
    });
  });

  return found.sort(compareMissed).map((f) => f.entry);
}

// Half-hour steps above `hours`, up to the cap.
function hoursAbove(hours) {
  const candidates = [];
  for (let h = Math.floor(hours / HOURS_STEP) * HOURS_STEP + HOURS_STEP; h <= MAX_DAILY_HOURS; h += HOURS_STEP) {
    candidates.push(h);
  }
  return candidates;
}

function missesNothing(input) {
  const plan = buildPlan(input);
  return findMissed({ ...input, plan }).length === 0;
}

/**
 * Decide what would let every assessment be met, by running the planner.
 *
 * @returns {{ action: 'reschedule' }
 *   | { action: 'increase_hours', dailyHours: number }
 *   | { action: 'reduce_work' }}
 */
function suggestFix(input) {
  if (missesNothing(input)) return { action: 'reschedule' };

  const current = positiveOr((input.prefs || {}).dailyHours, DEFAULT_DAILY_HOURS);
  for (const dailyHours of hoursAbove(current)) {
    const prefs = { ...input.prefs, dailyHours };
    if (missesNothing({ ...input, prefs })) return { action: 'increase_hours', dailyHours };
  }
  return { action: 'reduce_work' };
}

module.exports = {
  generateSchedule,
  nearestDeadline,
  toDateStr,
  conceptMinutes,
  buildPlan,
  findMissed,
  suggestFix,
};
