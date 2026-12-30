import { daysUntil, shortDate, weekdayShort } from './dashboard';
import { formatTime } from './format';
import { parseQuickAdd } from './quickAdd';

export const OPEN_PALETTE = 'studyos:open-palette';

// For buttons outside the palette. The keyboard shortcuts are in CommandPalette.
export const openPalette = () => window.dispatchEvent(new Event(OPEN_PALETTE));

// Screens the palette can open. `search` includes the names the spec uses.
export const SCREENS = [
  { id: 'dashboard', label: 'Today', search: ['dashboard', 'today', 'home'] },
  { id: 'schedule', label: 'Schedule', search: ['schedule', 'calendar', 'plan'] },
  { id: 'recall', label: 'Recall', search: ['recall'] },
  { id: 'courses', label: 'Courses', search: ['courses'] },
  { id: 'progress', label: 'Progress', search: ['progress'] },
  { id: 'settings', label: 'Settings', search: ['settings'] },
];

// `g` then a letter goes to a screen, as listed in the shortcut help.
export const GO_TO = {
  t: 'dashboard',
  s: 'schedule',
  r: 'recall',
  c: 'courses',
  p: 'progress',
};

const ACTIONS = [
  { id: 'add-course', label: 'Add course', search: ['add course', 'new course'] },
  { id: 'replan', label: 'Replan from today', search: ['replan', 'replan from today', 'rebuild plan'] },
  { id: 'focus', label: 'Start a focus timer', search: ['focus', 'timer', 'start a focus timer', 'study'] },
];

const IN_THE_TEXT = 58; // the score of a name that has the typed text somewhere
const MOST_RESULTS = 10;

function plain(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Higher is a closer match. 0 means the query is not in the text.
export function fuzzyScore(query, text) {
  const needle = plain(query);
  const haystack = plain(text);
  if (!needle || !haystack) return 0;
  if (haystack === needle) return 100;
  if (haystack.startsWith(needle)) return 86;
  if (haystack.split(' ').some((word) => word.startsWith(needle))) return 74;
  if (haystack.includes(needle)) return IN_THE_TEXT;

  let at = 0;
  let streak = 0;
  let bestStreak = 0;
  for (const letter of needle) {
    const found = haystack.indexOf(letter, at);
    if (found === -1) return 0;
    streak = found === at ? streak + 1 : 1;
    bestStreak = Math.max(bestStreak, streak);
    at = found + 1;
  }
  return 12 + bestStreak;
}

function bestScore(query, names) {
  return names.reduce((best, name) => Math.max(best, fuzzyScore(query, name)), 0);
}

export function isTypingTarget(node) {
  if (!node || node === document.body || node === document.documentElement) return false;
  const tag = node.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (node.isContentEditable) return true;
  return Boolean(node.closest?.('[contenteditable="true"]'));
}

export function isDialogOpen() {
  return Boolean(document.querySelector('[aria-modal="true"], [role="dialog"]'));
}

function dayLabel(dueOn, today) {
  const days = daysUntil(dueOn, today);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `${weekdayShort(dueOn)}, ${shortDate(dueOn)}`;
}

// What the parser took from the typed text, for the to-do row.
export function todoHint(parsed, { today, courses }) {
  const parts = [];
  if (parsed.dueOn) {
    parts.push(parsed.dueTime ? `${dayLabel(parsed.dueOn, today)} at ${formatTime(parsed.dueTime)}` : dayLabel(parsed.dueOn, today));
  } else if (parsed.dueTime) {
    parts.push(formatTime(parsed.dueTime));
  }
  const course = courses.find((entry) => entry.id === parsed.courseId);
  if (course) parts.push(course.name);
  return parts.length > 0 ? parts.join(' · ') : 'No day or course';
}

function screenItems(query) {
  return SCREENS
    .map((screen) => ({
      kind: 'screen',
      id: screen.id,
      label: screen.label,
      hint: 'Screen',
      score: query ? bestScore(query, [screen.label, ...screen.search]) : 1,
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
}

function topicItems(query, topics, kind) {
  const ranked = topics
    .map((topic) => ({
      kind,
      id: topic.id,
      label: topic.name,
      hint: topic.courseName,
      courseId: topic.courseId,
      courseName: topic.courseName,
      name: topic.name,
      score: query
        ? Math.max(fuzzyScore(query, topic.name) * 1.15, fuzzyScore(query, topic.courseName))
        : 1,
    }))
    .filter((item) => item.score > 0);
  if (query) ranked.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return ranked;
}

function actionItems(query) {
  return ACTIONS
    .map((action) => ({
      kind: 'action',
      id: action.id,
      label: action.label,
      hint: 'Action',
      score: query ? bestScore(query, [action.label, ...action.search]) : 1,
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
}

// Rows for the palette, best match first. An empty query shows screens and actions. Typed
// text can also be added as a to-do, which comes first when nothing contains the text.
export function paletteItems({ query, topics = [], courses = [], today, pickingFocus = false }) {
  const typed = query.trim();
  if (pickingFocus) return topicItems(typed, topics, 'focus');

  if (!typed) return [...screenItems(''), ...actionItems('')];
  const found = [...screenItems(typed), ...actionItems(typed), ...topicItems(typed, topics, 'topic')]
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST_RESULTS);
  const parsed = parseQuickAdd(query, { today, courses });
  const todo = {
    kind: 'todo',
    id: 'add-todo',
    label: `Add to-do “${parsed.title}”`,
    hint: todoHint(parsed, { today, courses }),
    parsed,
  };
  // Enter picks the first row, so scattered letters must not open something by accident.
  const sure = found.length > 0 && found[0].score >= IN_THE_TEXT;
  return sure ? [...found, todo] : [todo, ...found];
}

export function shortcutList() {
  return [
    { keys: '⌘K / Ctrl+K', does: 'Open search' },
    { keys: '/', does: 'Open search when you are not typing' },
    { keys: 'g then t', does: 'Go to Today' },
    { keys: 'g then s', does: 'Go to Schedule' },
    { keys: 'g then r', does: 'Go to Recall' },
    { keys: 'g then c', does: 'Go to Courses' },
    { keys: 'g then p', does: 'Go to Progress' },
    { keys: '?', does: 'Show this list' },
    { keys: 'Escape', does: 'Close' },
  ];
}
