// Pure helpers for the Today dashboard — no React, no I/O. Unit-tested in
// dashboard.test.js. Keeping these out of the component keeps the render code
// focused and the logic independently testable.

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

// Local YYYY-MM-DD (matches the schedule's day keys, which are local dates).
export function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Whole days from todayStr to dateStr. Anchored at noon so a DST transition
// (a 23- or 25-hour day) can't round to the wrong number of days.
export function daysUntil(dateStr, todayStr) {
  return Math.round((new Date(`${dateStr}T12:00:00`) - new Date(`${todayStr}T12:00:00`)) / 86400000);
}

// Consecutive fully-completed study days ending before today. Days with no
// tasks are skipped (a weekend gap doesn't break the streak); the walk stops at
// the first day whose tasks aren't all complete, bounded by the earliest day.
export function computeStreak(schedule, todayStr) {
  const dates = Object.keys(schedule);
  if (!dates.length) return 0;
  const earliest = dates.slice().sort()[0];
  let streak = 0;
  const d = new Date(`${todayStr}T12:00:00`);
  d.setDate(d.getDate() - 1);
  while (toDateStr(d) >= earliest) {
    const tasks = schedule[toDateStr(d)];
    if (tasks && tasks.length) {
      if (tasks.every((t) => t.completed)) streak += 1;
      else break;
    }
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

// Per-course completion: distinct completed conceptNames for a course (across
// the whole schedule) over its total conceptCount. Division guarded so a
// zero-concept course yields 0%, never NaN.
export function perCourseProgress(schedule, courses) {
  const done = {};
  Object.values(schedule)
    .flat()
    .forEach((t) => {
      if (t.completed) (done[t.courseId] ??= new Set()).add(t.conceptName);
    });
  return courses.map((c) => {
    const d = done[c.id]?.size || 0;
    const total = c.conceptCount || 0;
    return { id: c.id, name: c.name, done: d, total, pct: total ? Math.round((d / total) * 100) : 0 };
  });
}

// "Today" / "Tomorrow" / "In 4d" — pass { capitalize: false } for inline use.
export function dayLabel(days, { capitalize = true } = {}) {
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return capitalize ? `In ${days}d` : `in ${days}d`;
}

// Short "Jul 8" label for the upcoming-days rows.
export function shortDate(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}
