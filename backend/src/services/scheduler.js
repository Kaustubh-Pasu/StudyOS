const { randomUUID } = require('crypto');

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

/**
 * Generate a day-keyed study schedule.
 *
 * @param {Object[]} courses  Array of course JSON objects (from data/courses/).
 * @param {Object}   prefs    Preferences JSON: { availableDays, dailyHours, courseModes }.
 * @param {string}   todayStr Today's date as YYYY-MM-DD.
 * @returns {Object} Schedule keyed by YYYY-MM-DD date string.
 */
function generateSchedule(courses, prefs, todayStr) {
  const today = new Date(todayStr + 'T12:00:00');
  const availableDays = new Set(prefs.availableDays || []);
  const dailyMinutes = (prefs.dailyHours || 2) * 60;
  const courseModes = prefs.courseModes || {};

  // 1. Flatten all concepts with scheduling metadata.
  const allTasks = [];
  for (const course of courses) {
    for (let mi = 0; mi < course.modules.length; mi++) {
      const mod = course.modules[mi];
      const deadline = nearestDeadline(mod.assessmentDates, today);
      for (const concept of mod.concepts) {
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

module.exports = { generateSchedule, nearestDeadline, toDateStr };
