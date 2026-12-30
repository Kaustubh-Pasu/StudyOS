import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { sendJSON } from './api';
import { playChime, prepareChime } from './chime';
import {
  MIN_SECONDS,
  changeMode,
  describeTimer,
  formatClock,
  newTimer,
  pauseTimer,
  resumeTimer,
  settle,
  toSession,
  untilNextSecond,
} from './focusClock';
import { readFocus, readSettings, writeFocus, writeSettings } from './focusStorage';
import { formatMinutes } from './format';

const NOT_FOUND = 404;

// Sent to the window after study time was saved, for screens that show it.
export const SESSION_SAVED = 'studyos:session-saved';

const nothing = () => {};

// What useFocus() returns, and what it returns outside of a FocusProvider.
const FocusContext = createContext({
  active: null, // the timer, as describeTimer() returns it
  start: nothing, // (task from GET /schedule): starts it, or resumes the timer it already has
  pause: nothing,
  resume: nothing, // also ends a break
  finish: nothing, // (startedAt, stoppedAt): stops and saves the time; the topic itself is not marked finished
  discard: nothing, // (startedAt): stops without saving
  setMode: nothing, // (a key of MODES)
  sound: true,
  toggleSound: nothing,
  unsaved: [], // sessions that couldn't be saved, each with an `error`
  retryUnsaved: nothing, // (startedAt)
  dropUnsaved: nothing, // (startedAt)
  notice: null, // { text } about the last timer that stopped
  clearNotice: nothing,
});

// After all data was deleted: no timer, and no time still to be saved. An open provider
// reads the storage again.
export function forgetFocus() {
  writeFocus({ timer: null, unsaved: [] });
  window.dispatchEvent(new Event('storage'));
}

export const useFocus = () => useContext(FocusContext);

function postSession({ startedAt, seconds, studiedOn }, conceptId, courseId) {
  const body = { conceptId, courseId: courseId ?? null, startedAt, seconds, today: studiedOn };
  return sendJSON('/sessions', 'POST', body, 'Failed to save your study time.');
}

// A topic can be deleted while it is studied. Its time then still counts for the course.
async function saveSession(session) {
  const { id, courseId } = session.task;
  try {
    await postSession(session, id, courseId);
  } catch (err) {
    if (err.status !== NOT_FOUND || !courseId) throw err;
    await postSession(session, null, courseId);
  }
}

function describeSession({ seconds, task }) {
  return `${formatMinutes(Math.floor(seconds / 60))} on ${task.conceptName}`;
}

function pageTitle({ phase, running, secondsLeft, elapsedSeconds, task }) {
  if (phase === 'ready') return `Break over · ${task.conceptName}`;
  if (phase === 'break') return `Break ${formatClock(secondsLeft)} · ${task.conceptName}`;
  if (!running) return `Paused · ${task.conceptName}`;
  return `${formatClock(secondsLeft ?? elapsedSeconds)} · ${task.conceptName}`;
}

// Shows the timer in the page's title, and puts the old title back after it.
function usePageTitle(active) {
  const original = useRef(null);
  const title = active ? pageTitle(active) : null;
  useEffect(() => {
    if (title !== null) {
      original.current ??= document.title;
      document.title = title;
    } else if (original.current !== null) {
      document.title = original.current;
      original.current = null;
    }
  }, [title]);
}

export function FocusProvider({ children }) {
  const [focus, setFocus] = useState(readFocus);
  const [settings, setSettings] = useState(readSettings);
  const [now, setNow] = useState(Date.now);
  const [errors, setErrors] = useState({}); // why a session couldn't be saved, by its start
  const [notice, setNotice] = useState(null);

  function show(stored) {
    setFocus(stored);
    setNow(Date.now());
  }

  // Every change starts from what is stored, not from what this tab last showed, so that a
  // timer another tab stopped can't be stopped and saved again here.
  function update(change) {
    const stored = readFocus();
    const time = Date.now();
    const settled = { ...stored, timer: stored.timer && settle(stored.timer, time) };
    const next = change(settled, time);
    writeFocus(next);
    show(next);
  }

  function updateTimer(change) {
    update((stored, time) => ({ ...stored, timer: stored.timer && change(stored.timer, time) }));
  }

  // The tab that notices the end of a round or break stores it and plays the chime. The
  // others then find it stored.
  function tick() {
    const { timer } = readFocus();
    if (timer) {
      const settled = settle(timer, Date.now());
      if (settled !== timer) {
        updateTimer((current) => current);
        if (settled.breakSince !== null && readSettings().sound) playChime(settled.breakOver ? 'focus' : 'break');
        return;
      }
    }
    show(readFocus());
  }

  const { timer } = focus;
  useEffect(() => {
    const wait = timer && untilNextSecond(timer, Date.now());
    if (!wait) return undefined;
    const timeout = setTimeout(tick, wait);
    return () => clearTimeout(timeout);
  }, [timer, now]);

  useEffect(() => {
    function handleStorage() {
      show(readFocus());
      setSettings(readSettings());
    }
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', tick); // a hidden tab ticks late
    return () => {
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  function dropUnsaved(startedAt) {
    update((stored) => ({
      ...stored,
      unsaved: stored.unsaved.filter((session) => session.startedAt !== startedAt),
    }));
  }

  // The session stays stored until the backend has it. The backend knows a session it
  // already has, so sending it again after a lost answer is safe.
  async function send(session) {
    const { startedAt } = session;
    try {
      await saveSession(session);
    } catch (err) {
      if (err.status === NOT_FOUND) {
        dropUnsaved(startedAt);
        setNotice({ text: `${session.task.conceptName} and its course were deleted, so its time was not saved.` });
        return;
      }
      setErrors((current) => ({ ...current, [startedAt]: err.message }));
      return;
    }
    dropUnsaved(startedAt);
    setNotice({ text: `Saved ${describeSession(session)}.` });
    window.dispatchEvent(new Event(SESSION_SAVED));
  }

  // The page may have been closed before a session was saved.
  useEffect(() => {
    focus.unsaved.forEach(send);
  }, []);

  // Replaces the timer with `nextTimer(time)` and saves what it had.
  async function replaceTimer(isExpected, nextTimer, stoppedAt = Date.now()) {
    let session = null;
    update((stored, time) => {
      if (!isExpected(stored.timer)) return stored;
      session = stored.timer && toSession(stored.timer, stoppedAt);
      const worthSaving = session?.seconds >= MIN_SECONDS;
      return {
        timer: nextTimer(time),
        unsaved: worthSaving ? [...stored.unsaved, session] : stored.unsaved,
      };
    });
    if (!session) return;
    if (session.seconds >= MIN_SECONDS) await send(session);
    else setNotice({ text: `Less than a minute on ${session.task.conceptName}, so no time was saved.` });
  }

  function start(task) {
    prepareChime();
    setNotice(null);
    if (readFocus().timer?.task.id === task.id) {
      updateTimer(resumeTimer);
      return undefined;
    }
    return replaceTimer(() => true, (time) => newTimer(task, readSettings().mode, time));
  }

  // Another tab may have replaced the timer that this one still shows.
  const isTimer = (startedAt) => (current) => current?.startedAt === Date.parse(startedAt);

  // `stoppedAt` is when the student asked, if something slow came first.
  function finish(startedAt, stoppedAt) {
    return replaceTimer(isTimer(startedAt), () => null, stoppedAt);
  }

  function discard(startedAt) {
    update((stored) => (isTimer(startedAt)(stored.timer) ? { ...stored, timer: null } : stored));
  }

  function resume() {
    prepareChime();
    updateTimer(resumeTimer);
  }

  function saveSettings(changes) {
    const next = { ...readSettings(), ...changes };
    writeSettings(next);
    setSettings(next);
  }

  // The next timer starts in the mode that was last chosen.
  function setMode(mode) {
    prepareChime();
    saveSettings({ mode });
    updateTimer((current, time) => changeMode(current, mode, time));
  }

  // Turning the sound on plays it, so the student knows what to expect.
  function toggleSound() {
    const sound = !settings.sound;
    saveSettings({ sound });
    if (sound) prepareChime().then(() => playChime('focus'));
  }

  const active = timer && describeTimer(settle(timer, now), now);
  usePageTitle(active);

  const value = {
    active,
    start,
    pause: () => updateTimer(pauseTimer),
    resume,
    finish,
    discard,
    setMode,
    sound: settings.sound,
    toggleSound,
    unsaved: focus.unsaved
      .filter(({ startedAt }) => errors[startedAt])
      .map((session) => ({ ...session, error: errors[session.startedAt] })),
    retryUnsaved: (startedAt) => {
      const session = readFocus().unsaved.find((entry) => entry.startedAt === startedAt);
      return session ? send(session) : show(readFocus());
    },
    dropUnsaved,
    notice,
    clearNotice: () => setNotice(null),
  };

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}
