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

// True only for a calendar date that exists, written as YYYY-MM-DD. A syllabus can
// say "TBD", and an AI model can return 2026-02-30, which Date would roll over.
export function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00`);
  return !Number.isNaN(d.getTime()) && toDateStr(d) === value;
}

// Whole days from todayStr to dateStr. Anchored at noon so a DST transition
// (a 23- or 25-hour day) can't round to the wrong number of days.
export function daysUntil(dateStr, todayStr) {
  return Math.round((new Date(`${dateStr}T12:00:00`) - new Date(`${todayStr}T12:00:00`)) / 86400000);
}

// Every assessment from today on, soonest first. One without a real date is left out:
// there are no days to count, and it has no place in the order.
export function upcomingAssessments(courses, todayStr) {
  return datedAssessments(courses, todayStr).filter((a) => a.days >= 0);
}

function datedAssessments(courses, todayStr) {
  return courses
    .flatMap((c) => (c.assessments ?? []).map((a) => ({ course: c.name, courseId: c.id, ...a })))
    .filter((a) => isRealDate(a.date))
    .map((a) => ({ ...a, days: daysUntil(a.date, todayStr) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

// Where today and every assessment lie in the time the plan covers, as fractions from 0
// (its first day) to 1 (its last). Null when there is no time to show.
export function semesterSpan(schedule, courses, todayStr) {
  const assessments = datedAssessments(courses, todayStr);
  const dates = [...Object.keys(schedule), ...assessments.map((a) => a.date), todayStr].sort();
  const [start, end] = [dates[0], dates.at(-1)];
  const length = daysUntil(end, start);
  if (length === 0) return null;

  const at = (date) => daysUntil(date, start) / length;
  const months = [];
  for (let month = `${start.slice(0, 7)}-01`; month <= end; month = `${shiftDate(month, 32).slice(0, 7)}-01`) {
    if (month > start) months.push({ label: MONTHS_SHORT[Number(month.slice(5, 7)) - 1], at: at(month) });
  }
  return {
    today: at(todayStr),
    months,
    assessments: assessments.map((a) => ({ ...a, at: at(a.date) })),
  };
}

// The minutes planned for each of the next `count` days, split by course.
export function dailyLoad(schedule, todayStr, count = 7) {
  return Array.from({ length: count }, (_, i) => {
    const date = shiftDate(todayStr, i);
    const byCourse = new Map();
    for (const { courseId, courseName, minutes } of schedule[date] ?? []) {
      const course = byCourse.get(courseId) ?? { courseId, courseName, minutes: 0 };
      byCourse.set(courseId, { ...course, minutes: course.minutes + minutes });
    }
    const courses = [...byCourse.values()];
    return { date, courses, minutes: courses.reduce((sum, c) => sum + c.minutes, 0) };
  });
}

// The first day after today with topics on it, as { date, tasks }, or null.
export function nextStudyDay(schedule, todayStr) {
  const date = Object.keys(schedule).filter((d) => d > todayStr && schedule[d].length > 0).sort()[0];
  return date ? { date, tasks: schedule[date] } : null;
}

// Tasks planned for days before today that aren't finished.
export function countOverdue(schedule, todayStr) {
  return Object.entries(schedule)
    .filter(([date]) => date < todayStr)
    .flatMap(([, tasks]) => tasks)
    .filter((task) => !task.completed).length;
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

// Per-course completion: distinct completed concepts for a course (across the whole
// schedule) over its total conceptCount. Counted by id, because two concepts can have
// the same name. Division guarded so a zero-concept course yields 0%, never NaN.
export function perCourseProgress(schedule, courses) {
  const done = {};
  Object.values(schedule)
    .flat()
    .forEach((t) => {
      if (t.completed) (done[t.courseId] ??= new Set()).add(t.id);
    });
  return courses.map((c) => {
    const d = done[c.id]?.size || 0;
    const total = c.conceptCount || 0;
    return { id: c.id, name: c.name, done: d, total, pct: total ? Math.round((d / total) * 100) : 0 };
  });
}

// "Today" / "Tomorrow" / "In 4d" — pass { capitalize: false } for inline use.
export function dayLabel(days, { capitalize = true } = {}) {
  const label = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days}d`;
  return capitalize ? label : label.toLowerCase();
}

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// "Mon"
export function weekdayShort(dateStr) {
  return WEEKDAYS_SHORT[new Date(`${dateStr}T12:00:00`).getDay()];
}

// Short "Jul 8" label.
export function shortDate(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}

// "Jul 8", or "Jul 8, 2027" when it isn't in the same year as `todayStr`.
export function dateWithYear(dateStr, todayStr) {
  const year = dateStr.slice(0, 4);
  return year === todayStr.slice(0, 4) ? shortDate(dateStr) : `${shortDate(dateStr)}, ${year}`;
}
