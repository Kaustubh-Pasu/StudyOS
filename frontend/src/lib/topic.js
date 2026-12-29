import { useEffect, useRef, useState } from 'react';
import { requestJSON } from './api';
import { dateWithYear, weekdayShort } from './dashboard';
import { formatMinutes } from './format';

export const MAX_NOTES = 50_000; // characters, as in routes/topics.js

const SAVE_DELAY = 800; // milliseconds without typing
const KEEPALIVE_LIMIT = 60_000; // bytes; browsers refuse to outlive the page with more than 64 KB

// ── describing a topic ───────────────────────────────────────────────────────

function describeDay(date, today) {
  return date === today ? 'today' : `${weekdayShort(date)}, ${dateWithYear(date, today)}`;
}

// "Finished today", "Planned for Tue, Jul 7", "Was planned for Fri, Jul 3" or "Not planned yet".
export function describeStatus({ status, plannedOn, finishedOn }, today) {
  if (status === 'finished') return `Finished ${describeDay(finishedOn, today)}`;
  if (status === 'unplanned') return 'Not planned yet';
  return `${plannedOn < today ? 'Was planned' : 'Planned'} for ${describeDay(plannedOn, today)}`;
}

// How the time studied compares with the time the plan allows: { text, percent }.
export function describeStudyTime({ secondsStudied, minutes }) {
  const studied = Math.round(secondsStudied / 60);
  return {
    text: `${formatMinutes(studied)} of ${formatMinutes(minutes)}`,
    percent: Math.min(100, Math.round((studied / minutes) * 100)),
  };
}

// ── whether AI can help ──────────────────────────────────────────────────────

// Null until known. When it can't be found out, help is offered: a request that fails
// explains itself.
export function useAiReady() {
  const [ready, setReady] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    requestJSON('/settings', { signal: controller.signal }, 'Failed to load settings.')
      .then((settings) => setReady(Boolean(settings.ready)))
      .catch((err) => {
        if (err.name !== 'AbortError') setReady(true);
      });
    return () => controller.abort();
  }, []);
  return ready;
}

// ── notes that are never lost ────────────────────────────────────────────────

// Text that isn't saved yet is also kept in the browser, as { text, base }. `base` is what
// the server had when it was written.
const draftKey = (topicId) => `studyos-notes-${topicId}`;

function readDraft(topicId) {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(topicId)));
    return typeof draft?.text === 'string' ? draft : null;
  } catch {
    return null;
  }
}

// The browser can refuse to store anything. The notes are then only kept by saving them.
function writeDraft(topicId, draft) {
  try {
    if (draft) localStorage.setItem(draftKey(topicId), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(topicId));
  } catch {}
}

// What to show when a topic is opened with `draft` left over. If the notes were changed
// elsewhere since, both texts are kept, one below the other.
export function mergeDraft(stored, draft) {
  if (!draft || draft.text === stored) return stored;
  if (draft.base === stored || draft.text.includes(stored)) return draft.text;
  return `${stored}\n\n${draft.text}`;
}

function putNotes(topicId, notes) {
  const body = JSON.stringify({ notes });
  const options = {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: new Blob([body]).size < KEEPALIVE_LIMIT,
  };
  return requestJSON(`/topics/${encodeURIComponent(topicId)}/notes`, options, 'Failed to save your notes.');
}

// Notes that save themselves: after a pause in typing, when the page is hidden and when the
// topic is left. `stored` is what the server has. Returns { text, status, error, change, save },
// where `status` is 'idle', 'waiting', 'saving', 'saved' or 'failed'. `save()` resolves when
// there is nothing left to save or saving failed.
export function useNotes(topicId, stored) {
  const [text, setText] = useState(() => mergeDraft(stored, readDraft(topicId)));
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const latest = useRef(text);
  const saved = useRef(stored);
  const timer = useRef(null);
  const running = useRef(null);

  // One request at a time, so an older text can't arrive last. Repeats for text typed meanwhile.
  async function saveAll() {
    while (latest.current !== saved.current) {
      const notes = latest.current;
      try {
        if (notes.length > MAX_NOTES) {
          throw new Error(`These notes are ${(notes.length - MAX_NOTES).toLocaleString()} characters too long to save.`);
        }
        setStatus('saving');
        await putNotes(topicId, notes);
      } catch (err) {
        setError(err.message);
        setStatus('failed');
        return;
      }
      saved.current = notes;
    }
    setError(null);
    setStatus((current) => (current === 'idle' ? current : 'saved'));
    // The topic may have been opened again since, with newer text in the draft.
    if (readDraft(topicId)?.text === saved.current) writeDraft(topicId, null);
  }

  function save() {
    clearTimeout(timer.current);
    running.current ??= saveAll().finally(() => {
      running.current = null;
    });
    return running.current;
  }

  function change(next) {
    setText(next);
    latest.current = next;
    writeDraft(topicId, { text: next, base: saved.current });
    setStatus((current) => (current === 'failed' ? current : 'waiting'));
    clearTimeout(timer.current);
    timer.current = setTimeout(save, SAVE_DELAY);
  }

  useEffect(() => {
    save(); // a draft from an earlier visit
    const saveWhenHidden = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', saveWhenHidden);
      save();
    };
  }, []);

  return { text, status, error, change, save };
}
