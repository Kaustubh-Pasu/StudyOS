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

module.exports = { WEEKDAYS, isValidDate, addDays, weekdayName, toLocalDate };
