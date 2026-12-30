import { toDateStr } from './dashboard';

// The focus timer's rules, pure. A timer stores when things started, never how long they have
// lasted, so a sleeping tab, a reload and a second tab all read the same time from it.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
export const MAX_SECONDS = 12 * 60 * 60; // the most the backend stores for one session
const LONGEST = MAX_SECONDS * SECOND;
export const MIN_SECONDS = 60; // less than this isn't worth saving

// `focus` and `rest` are the lengths of a round and its break. Counting up has neither.
export const MODES = {
  up: { label: 'Count up' },
  '25/5': { label: '25 / 5', focus: 25 * MINUTE, rest: 5 * MINUTE },
  '50/10': { label: '50 / 10', focus: 50 * MINUTE, rest: 10 * MINUTE },
};
export const DEFAULT_MODE = 'up';

// `banked` is the time studied before `runningSince`, which is null while the timer stands
// still. `roundStart` is how much was banked when this round began. A break has a
// `breakSince`, and `breakOver` once it has lasted long enough.
export function newTimer({ id, conceptName, courseId, courseName, minutes }, mode, now) {
  return {
    task: { id, conceptName, courseId, courseName, minutes },
    startedAt: now,
    mode,
    banked: 0,
    runningSince: now,
    roundStart: 0,
    round: 1,
    breakSince: null,
    breakOver: false,
  };
}

// The clock can be set back while a timer runs; time never runs backwards here.
const since = (start, now) => Math.max(0, now - start);

// Never more than one session can hold, whatever the clock or the stored timer says.
function studied(timer, now) {
  const running = timer.runningSince === null ? 0 : since(timer.runningSince, now);
  return Math.min(LONGEST, timer.banked + running);
}

// Ends a round or a break that is over by now. A break starts by itself, at the moment its
// round ended. The next round doesn't: a student who walked away isn't studying. Returns the
// same object when nothing changed.
export function settle(timer, now) {
  const { focus, rest } = MODES[timer.mode];
  if (timer.breakSince !== null) {
    if (timer.breakOver || since(timer.breakSince, now) < rest) return timer;
    return { ...timer, breakOver: true };
  }
  if (timer.runningSince === null) return timer;

  const limit = focus ? Math.min(LONGEST, timer.roundStart + focus) : LONGEST;
  if (studied(timer, now) < limit) return timer;
  const stopped = { ...timer, banked: limit, runningSince: null };
  if (limit === LONGEST) return stopped;
  const breakSince = timer.runningSince + limit - timer.banked;
  return settle({ ...stopped, roundStart: limit, round: timer.round + 1, breakSince }, now);
}

export function pauseTimer(timer, now) {
  return { ...timer, banked: studied(timer, now), runningSince: null };
}

// Goes on after a pause, and also ends a break early or starts the round after it.
export function resumeTimer(timer, now) {
  if (timer.runningSince !== null || timer.banked >= LONGEST) return timer;
  return { ...timer, runningSince: now, breakSince: null, breakOver: false };
}

// The time so far is kept, and a new round starts from here. Choosing another mode during a
// break ends the break, and the timer waits to be resumed.
export function changeMode(timer, mode, now) {
  if (mode === timer.mode) return timer;
  const banked = studied(timer, now);
  const runningSince = timer.runningSince === null ? null : now;
  return { ...timer, mode, banked, runningSince, roundStart: banked, round: 1, breakSince: null, breakOver: false };
}

function phaseOf(timer) {
  if (timer.breakSince === null) return 'focus';
  return timer.breakOver ? 'ready' : 'break';
}

// How far the ring is filled, from 0 to 1. Counting up fills it over the time the plan
// allows, or every hour when that isn't known.
function progressOf({ task, mode }, phase, elapsed, left) {
  const { focus, rest } = MODES[mode];
  if (phase === 'ready') return 0;
  if (phase === 'break') return left / rest;
  if (focus) return 1 - left / focus;
  if (task.minutes > 0) return Math.min(1, elapsed / (task.minutes * MINUTE));
  return (elapsed % (60 * MINUTE)) / (60 * MINUTE);
}

// What the screens show of a settled timer. `running` is whether study time is being counted,
// so it is false during a break. `secondsLeft` is what is left of the round or break, and null
// when counting up.
export function describeTimer(timer, now) {
  const { focus, rest } = MODES[timer.mode];
  const phase = phaseOf(timer);
  const elapsed = studied(timer, now);
  let left = null;
  if (phase === 'break') left = rest - since(timer.breakSince, now);
  else if (focus) left = phase === 'ready' ? focus : timer.roundStart + focus - elapsed;

  return {
    task: timer.task,
    startedAt: new Date(timer.startedAt).toISOString(),
    elapsedSeconds: Math.floor(elapsed / SECOND),
    running: timer.runningSince !== null,
    mode: timer.mode,
    phase,
    round: timer.round,
    secondsLeft: left === null ? null : Math.ceil(left / SECOND),
    progress: progressOf(timer, phase, elapsed, left),
    full: elapsed >= LONGEST,
  };
}

// Milliseconds until the time on screen changes, or null while it stands still.
export function untilNextSecond(timer, now) {
  if (timer.runningSince !== null) return SECOND - (studied(timer, now) % SECOND);
  if (timer.breakSince !== null && !timer.breakOver) return SECOND - (since(timer.breakSince, now) % SECOND);
  return null;
}

// What is saved of a timer that was stopped. It counts for the day it was started.
export function toSession(timer, now) {
  const { startedAt, elapsedSeconds, task } = describeTimer(settle(timer, now), now);
  return { task, startedAt, seconds: elapsedSeconds, studiedOn: toDateStr(new Date(timer.startedAt)) };
}

// 65 → "1:05", 3725 → "1:02:05"
export function formatClock(seconds) {
  const pad = (value) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = pad(seconds % 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`;
}
