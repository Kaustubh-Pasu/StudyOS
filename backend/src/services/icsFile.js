const crypto = require('crypto');
const { isValidDate, addDays } = require('../lib/dates');
const { RequestError } = require('../lib/errors');
const { conceptMinutes } = require('./scheduler');

const MAX_OCTETS = 75;
const VALID_INCLUDES = new Set(['plan', 'exams', 'todos']);
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DEFAULT_TODO_MINUTES = 30;

// Parses the comma-separated `include` query parameter; omits mean everything.
function parseInclude(raw) {
  if (raw === undefined) return new Set(VALID_INCLUDES);
  if (typeof raw !== 'string') {
    throw new RequestError('include must be a comma-separated list of plan, exams and todos.');
  }
  if (raw.trim() === '') return new Set();
  const parts = raw.split(',').map((part) => part.trim());
  for (const part of parts) {
    if (!part || !VALID_INCLUDES.has(part)) {
      throw new RequestError('include may only contain plan, exams and todos.');
    }
  }
  return new Set(parts);
}

// RFC 5545 Section 3.3.11 TEXT escaping: backslashes first, then line breaks, semicolons and commas.
function escapeText(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

// Folds a single content line at 75 UTF-8 octets using CRLF + SPACE, never splitting a code point.
function foldLine(line) {
  if (Buffer.byteLength(line, 'utf8') <= MAX_OCTETS) return line;
  const segments = [];
  let current = '';
  let bytes = 0;

  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (bytes + chBytes > MAX_OCTETS && current !== '' && current !== ' ') {
      segments.push(current);
      current = ` ${ch}`;
      bytes = 1 + chBytes;
    } else {
      current += ch;
      bytes += chBytes;
    }
  }
  if (current !== '') segments.push(current);
  return segments.join('\r\n');
}

function formatUtcStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${String(date.getUTCFullYear()).padStart(4, '0')}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

function formatAllDay(dateStr) {
  return dateStr.replace(/-/g, '');
}

function formatLocalDateTime(dateStr, timeStr) {
  const [, hh, mm] = TIME_PATTERN.exec(timeStr);
  return `${formatAllDay(dateStr)}T${hh}${mm}00`;
}

function addMinutesToLocal(dateStr, timeStr, delta) {
  const [, hh, mm] = TIME_PATTERN.exec(timeStr);
  const total = Number(hh) * 60 + Number(mm) + delta;
  const dayOffset = Math.floor(total / 1440);
  const rem = total % 1440;
  const endH = String(Math.floor(rem / 60)).padStart(2, '0');
  const endM = String(rem % 60).padStart(2, '0');
  return {
    dateStr: dayOffset > 0 ? addDays(dateStr, dayOffset) : dateStr,
    timeStr: `${endH}:${endM}`,
  };
}

function stableHash(parts) {
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
}

function capitalize(text) {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function buildPlanEvents(planEntries, stamp) {
  const byDate = new Map();
  for (const entry of planEntries) {
    if (!isValidDate(entry.date)) continue;
    const list = byDate.get(entry.date);
    if (list) list.push(entry);
    else byDate.set(entry.date, [entry]);
  }

  const events = [];
  for (const [date, tasks] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const noun = tasks.length === 1 ? 'topic' : 'topics';
    const summary = `Study plan: ${tasks.length} ${noun}`;
    const lines = tasks.map((t) => {
      const prefix = t.completed ? '[Done] ' : '';
      const minutes = conceptMinutes(t.difficulty ?? 3);
      return `${prefix}${t.courseName}: ${t.conceptName} (${minutes} min)`;
    });
    events.push([
      'BEGIN:VEVENT',
      `UID:plan-${date}@studyos.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${formatAllDay(date)}`,
      `DTEND;VALUE=DATE:${formatAllDay(addDays(date, 1))}`,
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText(lines.join('\n'))}`,
      'CATEGORIES:Study plan',
      'END:VEVENT',
    ]);
  }
  return events;
}

// Groups identical assessments (type, date, description) across modules of the same
// course while keeping repeats within the same module distinct, matching outline.js.
function groupAssessments(rows) {
  const byCourse = new Map();
  for (const row of rows) {
    let courseGroups = byCourse.get(row.courseId);
    if (!courseGroups) {
      courseGroups = { moduleCopies: new Map(), groups: new Map() };
      byCourse.set(row.courseId, courseGroups);
    }
    let copies = courseGroups.moduleCopies.get(row.moduleId);
    if (!copies) {
      copies = new Map();
      courseGroups.moduleCopies.set(row.moduleId, copies);
    }
    const rowKey = JSON.stringify([row.type ?? null, row.date ?? null, row.description ?? null]);
    const copy = (copies.get(rowKey) ?? 0) + 1;
    copies.set(rowKey, copy);

    const groupKey = `${copy} ${rowKey}`;
    let group = courseGroups.groups.get(groupKey);
    if (!group) {
      group = {
        courseId: row.courseId,
        courseName: row.courseName,
        type: row.type ?? null,
        date: row.date ?? null,
        description: row.description ?? null,
        copy,
        moduleNames: [],
      };
      courseGroups.groups.set(groupKey, group);
    }
    if (row.moduleName && !group.moduleNames.includes(row.moduleName)) {
      group.moduleNames.push(row.moduleName);
    }
  }

  return [...byCourse.values()]
    .flatMap(({ groups }) => [...groups.values()])
    .filter((item) => isValidDate(item.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.courseId.localeCompare(b.courseId));
}

function formatAssessmentTitle(assessment) {
  const type = assessment.type?.trim() || '';
  const description = assessment.description?.trim() || '';
  let label;
  if (type && description) {
    label = description.toLowerCase().includes(type.toLowerCase())
      ? description
      : `${capitalize(type)}: ${description}`;
  } else if (description) {
    label = description;
  } else if (type) {
    label = capitalize(type);
  } else {
    label = 'Assessment';
  }
  return `${assessment.courseName}: ${label}`;
}

function buildExamEvents(assessmentRows, stamp) {
  return groupAssessments(assessmentRows).map((item) => {
    const uidHash = stableHash([item.courseId, item.type ?? '', item.date, item.description ?? '', item.copy]);
    const lines = [
      'BEGIN:VEVENT',
      `UID:exam-${uidHash}@studyos.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${formatAllDay(item.date)}`,
      `DTEND;VALUE=DATE:${formatAllDay(addDays(item.date, 1))}`,
      `SUMMARY:${escapeText(formatAssessmentTitle(item))}`,
    ];
    if (item.moduleNames.length > 0) {
      lines.push(`DESCRIPTION:${escapeText(`Modules: ${item.moduleNames.join(', ')}`)}`);
    }
    lines.push('CATEGORIES:Assessment', 'END:VEVENT');
    return lines;
  });
}

function buildTodoEvents(todos, stamp) {
  const events = [];
  for (const todo of todos) {
    if (!isValidDate(todo.dueOn)) continue;
    const lines = [
      'BEGIN:VEVENT',
      `UID:todo-${todo.id}@studyos.local`,
      `DTSTAMP:${stamp}`,
    ];
    if (typeof todo.dueTime === 'string' && TIME_PATTERN.test(todo.dueTime)) {
      const end = addMinutesToLocal(todo.dueOn, todo.dueTime, DEFAULT_TODO_MINUTES);
      lines.push(`DTSTART:${formatLocalDateTime(todo.dueOn, todo.dueTime)}`);
      lines.push(`DTEND:${formatLocalDateTime(end.dateStr, end.timeStr)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${formatAllDay(todo.dueOn)}`);
      lines.push(`DTEND;VALUE=DATE:${formatAllDay(addDays(todo.dueOn, 1))}`);
    }
    lines.push(`SUMMARY:${escapeText(todo.title)}`);
    if (todo.courseName) {
      lines.push(`DESCRIPTION:${escapeText(`Course: ${todo.courseName}`)}`);
    }
    lines.push('CATEGORIES:To-do', 'END:VEVENT');
    events.push(lines);
  }
  return events;
}

// Builds a complete RFC 5545 VCALENDAR string with CRLF line endings and folded lines.
function buildIcsCalendar({
  include = new Set(VALID_INCLUDES),
  planEntries = [],
  assessmentRows = [],
  todos = [],
  now = new Date(),
} = {}) {
  const stamp = formatUtcStamp(now);
  const eventBlocks = [];
  if (include.has('plan')) eventBlocks.push(...buildPlanEvents(planEntries, stamp));
  if (include.has('exams')) eventBlocks.push(...buildExamEvents(assessmentRows, stamp));
  if (include.has('todos')) eventBlocks.push(...buildTodoEvents(todos, stamp));

  const rawLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StudyOS//StudyOS Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'NAME:StudyOS',
    'X-WR-CALNAME:StudyOS',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...eventBlocks.flat(),
    'END:VCALENDAR',
  ];

  return `${rawLines.map(foldLine).join('\r\n')}\r\n`;
}

module.exports = {
  parseInclude,
  escapeText,
  foldLine,
  groupAssessments,
  buildIcsCalendar,
};
