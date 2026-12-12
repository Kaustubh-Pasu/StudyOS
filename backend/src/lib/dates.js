// Calendar-date helpers. Dates are 'YYYY-MM-DD' strings, and all arithmetic is
// done in UTC so results never depend on the server's timezone or DST rules.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function formatDate(year, month, day) {
  const pad = (n, width) => String(n).padStart(width, '0');
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

// Midnight UTC for a date string already known to be well formed.
function toUtcDate(dateStr) {
  const [, y, m, d] = DATE_PATTERN.exec(dateStr);
  const date = new Date(0);
  date.setUTCFullYear(Number(y), Number(m) - 1, Number(d));
  return date;
}

// True only for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30).
function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = toUtcDate(value);
  return (
    formatDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()) === value
  );
}

// The closest real date to a string shaped like YYYY-MM-DD: 2026-02-30 becomes
// 2026-02-28. Real dates come back unchanged.
function clampDate(dateStr) {
  const [year, month, day] = DATE_PATTERN.exec(dateStr).slice(1).map(Number);
  const realMonth = Math.min(Math.max(month, 1), 12);
  const firstOfMonth = toUtcDate(formatDate(year, realMonth, 1));
  // Day 0 of the next month is the last day of this one.
  firstOfMonth.setUTCMonth(realMonth, 0);
  const lastDay = firstOfMonth.getUTCDate();
  return formatDate(year, realMonth, Math.min(Math.max(day, 1), lastDay));
}

function addDays(dateStr, n) {
  const date = toUtcDate(dateStr);
  date.setUTCDate(date.getUTCDate() + n);
  return formatDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function weekdayName(dateStr) {
  return WEEKDAYS[toUtcDate(dateStr).getUTCDay()];
}

// The calendar date a Date shows in the local timezone.
function toLocalDate(date) {
  return formatDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

module.exports = { WEEKDAYS, isValidDate, clampDate, addDays, weekdayName, toLocalDate };
