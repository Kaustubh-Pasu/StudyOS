import { isRealDate } from './dashboard';

/**
 * Build the 7-column grid for a given month.
 * Returns an array of { day, dateStr } objects (or null for padding cells).
 * Length is always a multiple of 7.
 */
export function buildCalendarCells(year, month) {
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = Array(firstDayOfWeek).fill(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      dateStr: `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/**
 * Derive the visual state of a calendar cell from the schedule data.
 */
export function getCellState(dateStr, schedule, today) {
  const tasks = schedule?.[dateStr] ?? [];
  const hasWork = tasks.length > 0;
  const allDone = hasWork && tasks.every((t) => t.completed);
  return {
    hasWork,
    allDone,
    isToday: dateStr === today,
    taskCount: tasks.length,
  };
}

/**
 * Whether a calendar cell should be clickable — it has scheduled work, or it's
 * today (today is always selectable so it can route to the empty-day state).
 */
export function isCellSelectable(state) {
  return state.hasWork || state.isToday;
}

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Format a YYYY-MM-DD string as a short human-readable date, e.g. "Mon, Jun 15".
 * Parsed at noon local time to avoid timezone-driven off-by-one date drift.
 */
export function formatDisplayDate(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  return `${SHORT_WEEKDAYS[d.getDay()]}, ${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/**
 * The assessments of `GET /courses`, as a Map from date to [{ course, courseId, type,
 * description }]. One without a date, such as "TBD", has no place in a calendar.
 */
/**
 * Open and recently finished to-dos, as a Map from due day to the to-dos of that day.
 * One without a day has no place in a calendar.
 */
export function todosByDate(todos) {
  const byDate = new Map();
  for (const todo of todos ?? []) {
    if (!todo.dueOn) continue;
    byDate.set(todo.dueOn, [...(byDate.get(todo.dueOn) ?? []), todo]);
  }
  return byDate;
}

export function assessmentsByDate(courses) {
  const byDate = new Map();
  for (const { id, name, assessments = [] } of courses) {
    for (const { date, type, description } of assessments) {
      if (!isRealDate(date)) continue;
      byDate.set(date, [...(byDate.get(date) ?? []), { course: name, courseId: id, type, description }]);
    }
  }
  return byDate;
}
