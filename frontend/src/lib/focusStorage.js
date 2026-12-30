import { DEFAULT_MODE, MODES } from './focusClock';

// Keeps the focus timer in localStorage, which every tab shares and a reload leaves alone.
const TIMER_KEY = 'studyos-focus';
const SETTINGS_KEY = 'studyos-focus-settings';

const isTime = (value) => value === null || Number.isFinite(value);

function isTask(task) {
  return typeof task?.id === 'string' && typeof task.conceptName === 'string';
}

function isTimer(timer) {
  return isTask(timer?.task)
    && Object.hasOwn(MODES, timer.mode)
    && [timer.startedAt, timer.banked, timer.roundStart, timer.round].every(Number.isFinite)
    && isTime(timer.runningSince)
    && isTime(timer.breakSince);
}

function isSession(session) {
  return isTask(session?.task) && typeof session.startedAt === 'string' && Number.isInteger(session.seconds);
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// `timer` is the one timer there can be, and `unsaved` holds stopped sessions until the
// backend has them. Anything unreadable is left out.
function toFocus(stored) {
  return {
    timer: isTimer(stored?.timer) ? stored.timer : null,
    unsaved: Array.isArray(stored?.unsaved) ? stored.unsaved.filter(isSession) : [],
  };
}

function toSettings(stored) {
  return {
    mode: Object.hasOwn(MODES, stored?.mode ?? '') ? stored.mode : DEFAULT_MODE,
    sound: stored?.sound !== false,
  };
}

// Used instead of localStorage when the browser blocks it, so the timer still works until
// the page is closed.
const memory = new Map();

function read(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    return parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
}

export const readFocus = () => toFocus(read(TIMER_KEY));
export const writeFocus = (focus) => write(TIMER_KEY, focus);
export const readSettings = () => toSettings(read(SETTINGS_KEY));
export const writeSettings = (settings) => write(SETTINGS_KEY, settings);
