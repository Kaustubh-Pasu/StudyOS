import { isRealDate, shiftDate, toDateStr } from './dashboard';

// Reads "essay draft fri 5pm #bio" as a to-do.

const WEEKDAYS = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const MONTHS = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

const MONTH_OR_DAY = Object.keys(MONTHS).join('|');

function pad(n) {
  return String(n).padStart(2, '0');
}

function weekdayIndex(today) {
  return new Date(`${today}T12:00:00`).getDay();
}

// The next time this weekday falls, counting today. `next` always skips a week
// past that, so "next fri" is never the Friday that "fri" would have meant.
function nextWeekday(today, weekday, { skipWeek = false } = {}) {
  const delta = (weekday - weekdayIndex(today) + 7) % 7;
  const first = shiftDate(today, delta);
  return skipWeek ? shiftDate(first, 7) : first;
}

function nextMonthDay(today, month, day) {
  const year = Number(today.slice(0, 4));
  const candidate = `${year}-${pad(month)}-${pad(day)}`;
  if (!isRealDate(candidate)) return null;
  return candidate >= today ? candidate : `${year + 1}-${pad(month)}-${pad(day)}`;
}

function parseClock(hour, minute, meridiem) {
  let hours = Number(hour);
  const minutes = minute === undefined || minute === '' ? 0 : Number(minute);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    const pm = meridiem.toLowerCase() === 'pm';
    if (hours === 12) hours = pm ? 12 : 0;
    else if (pm) hours += 12;
  } else if (hours > 23) {
    return null;
  }
  return `${pad(hours)}:${pad(minutes)}`;
}

function take(text, pattern) {
  const match = pattern.exec(text);
  if (!match) return null;
  return {
    match,
    text: `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/\s+/g, ' ').trim(),
  };
}

function courseCode(name) {
  const match = name.trim().match(/^([A-Za-z]{2,})\s*(\d{2,}[A-Za-z]?)/);
  return match ? `${match[1].toLowerCase()}${match[2].toLowerCase()}` : null;
}

function findCourseByTag(tag, courses) {
  const needle = tag.toLowerCase();
  const ranked = courses
    .map((course) => {
      const name = course.name.toLowerCase();
      const code = courseCode(course.name);
      let score = 0;
      if (code === needle || name === needle) score = 3;
      else if (name.startsWith(needle) || (code && code.startsWith(needle))) score = 2;
      else if (name.includes(needle)) score = 1;
      return { course, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.course.name.length - b.course.name.length);
  return ranked[0]?.course ?? null;
}

function findCourseByCode(text, courses) {
  const compact = text.toLowerCase().replace(/\s+/g, '');
  return courses.find((course) => {
    const code = courseCode(course.name);
    return code && compact === code;
  }) ?? null;
}

function readCourse(text, courses) {
  const tag = take(text, /(^|[\s])#([A-Za-z][A-Za-z0-9]*)\b/);
  if (tag) {
    const course = findCourseByTag(tag.match[2], courses);
    if (course) return { courseId: course.id, text: tag.text };
  }

  for (const course of courses) {
    const code = courseCode(course.name);
    if (!code) continue;
    const letters = code.replace(/\d.*$/, '');
    const digits = code.slice(letters.length);
    const pattern = new RegExp(`\\b${letters}\\s*${digits}\\b`, 'i');
    const found = take(text, pattern);
    if (found && findCourseByCode(found.match[0], courses)) {
      return { courseId: course.id, text: found.text };
    }
  }

  return { courseId: null, text };
}

function readTime(text) {
  const patterns = [
    { pattern: /\b(?:at\s+)?(\d{1,2}):(\d{2})\s*(am|pm)\b/i, hour: 1, minute: 2, meridiem: 3 },
    { pattern: /\b(?:at\s+)?(\d{1,2})\s*(am|pm)\b/i, hour: 1, minute: null, meridiem: 2 },
    { pattern: /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/, hour: 1, minute: 2, meridiem: null },
    { pattern: /\bat\s+(\d{1,2})\b/i, hour: 1, minute: null, meridiem: null },
  ];
  for (const { pattern, hour, minute, meridiem } of patterns) {
    const found = take(text, pattern);
    if (!found) continue;
    const hours = Number(found.match[hour]);
    // Nobody plans homework for "at 5" in the morning.
    const bareAfternoon = !minute && !meridiem && hours >= 1 && hours <= 7;
    const dueTime = parseClock(
      hours,
      minute ? found.match[minute] : '0',
      meridiem ? found.match[meridiem] : bareAfternoon ? 'pm' : null
    );
    if (dueTime) return { dueTime, text: found.text };
  }
  return { dueTime: null, text };
}

function readDate(text, today) {
  const inDays = take(text, /\bin\s+(\d{1,3})\s+days?\b/i);
  if (inDays) {
    return { dueOn: shiftDate(today, Number(inDays.match[1])), text: inDays.text };
  }

  const named = take(text, /\b(today|tomorrow|tmr)\b/i);
  if (named) {
    const word = named.match[1].toLowerCase();
    return { dueOn: word === 'today' ? today : shiftDate(today, 1), text: named.text };
  }

  const nextDay = take(text, new RegExp(`\\bnext\\s+(${Object.keys(WEEKDAYS).join('|')})\\b`, 'i'));
  if (nextDay) {
    return {
      dueOn: nextWeekday(today, WEEKDAYS[nextDay.match[1].toLowerCase()], { skipWeek: true }),
      text: nextDay.text,
    };
  }

  const weekdayPattern = new RegExp(`\\b(${Object.keys(WEEKDAYS).join('|')})\\b`, 'i');
  const weekdayMatch = weekdayPattern.exec(text);
  if (weekdayMatch) {
    const word = weekdayMatch[1].toLowerCase();
    const rest = `${text.slice(0, weekdayMatch.index)} ${text.slice(weekdayMatch.index + weekdayMatch[0].length)}`
      .replace(/\s+/g, ' ')
      .trim();
    const after = text.slice(weekdayMatch.index + weekdayMatch[0].length).trim();
    // "sat" and "sun" are also ordinary words ("sat prep"), so they count only at the end.
    const ambiguous = (word === 'sat' || word === 'sun') && after !== '';
    if (!ambiguous) {
      return { dueOn: nextWeekday(today, WEEKDAYS[word]), text: rest };
    }
  }

  const monthDay = take(text, new RegExp(`\\b(${MONTH_OR_DAY})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'));
  if (monthDay) {
    const dueOn = nextMonthDay(today, MONTHS[monthDay.match[1].toLowerCase()], Number(monthDay.match[2]));
    if (dueOn) return { dueOn, text: monthDay.text };
  }

  const slash = take(text, /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slash) {
    const month = Number(slash.match[1]);
    const day = Number(slash.match[2]);
    if (slash.match[3]) {
      let year = Number(slash.match[3]);
      if (year < 100) year += 2000;
      const dueOn = `${year}-${pad(month)}-${pad(day)}`;
      if (isRealDate(dueOn)) return { dueOn, text: slash.text };
    } else {
      const dueOn = nextMonthDay(today, month, day);
      if (dueOn) return { dueOn, text: slash.text };
    }
  }

  return { dueOn: null, text };
}

export function parseQuickAdd(text, { today, courses = [] } = {}) {
  const original = String(text ?? '').trim();
  if (!original) {
    return { title: '', dueOn: null, dueTime: null, courseId: null };
  }

  const day = today || toDateStr(new Date());
  const course = readCourse(original, courses);
  const time = readTime(course.text);
  const date = readDate(time.text, day);

  let dueOn = date.dueOn;
  const dueTime = time.dueTime;
  if (dueTime && !dueOn) dueOn = day;

  const title = date.text.trim() || original;
  return { title, dueOn, dueTime, courseId: course.courseId };
}
