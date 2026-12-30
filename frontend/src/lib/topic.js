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

// After all data was deleted.
export function forgetDrafts() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(draftKey('')))
      .forEach((key) => localStorage.removeItem(key));
  } catch {}
}

function putNotes(topicId, notes, revision) {
  const body = JSON.stringify({ notes, revision });
  const options = {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: new Blob([body]).size < KEEPALIVE_LIMIT,
  };
  return requestJSON(`/topics/${encodeURIComponent(topicId)}/notes`, options, 'Failed to save your notes.');
}

const CHANGED_ELSEWHERE = 409;
const REMEMBERED = 5;

function isNotesConflict(err) {
  if (err.status !== CHANGED_ELSEWHERE || typeof err.data?.notes !== 'string') return false;
  const { revision } = err.data;
  if (revision === null) return err.data.notes === '';
  return typeof revision === 'string' && revision.trim() !== '';
}

// What this page sent for each topic: { queue, texts }. Leaving a topic and opening it again
// makes a new editor while the old one may still be saving. They take turns, and `texts` tells
// their own saves apart from a change made in another tab.
const sentNotes = new Map();

function sentFor(topicId) {
  if (!sentNotes.has(topicId)) sentNotes.set(topicId, { queue: null, texts: [] });
  return sentNotes.get(topicId);
}

// A draft is newer than any text this page sent itself, so it isn't put below that.
function openingText(topicId, stored) {
  const draft = readDraft(topicId);
  return draft && sentFor(topicId).texts.includes(stored) ? draft.text : mergeDraft(stored, draft);
}

// Notes that save themselves: after a pause in typing, when the page is hidden and when the
// topic is left. `stored` and `storedRevision` are what the server has. Returns { text, status, error, change, save },
// where `status` is 'idle', 'waiting', 'saving', 'saved' or 'failed'. `save()` resolves to
// whether everything is saved.
export function useNotes(topicId, stored, storedRevision) {
  const [text, setText] = useState(() => openingText(topicId, stored));
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const latest = useRef(text);
  const edited = useRef(text !== stored);
  const saved = useRef(stored); // null after a failure, when the server may have either text
  const base = useRef(stored); // the last text known to be on the server
  const revision = useRef(storedRevision);
  const timer = useRef(null);
  const running = useRef(null);

  function remember(notes, nextRevision) {
    revision.current = nextRevision;
    base.current = notes;
    saved.current = notes;
  }

  // Someone else's text is kept with ours. Our own, from a save whose answer was lost or an
  // editor that was left, is simply replaced.
  function takeOver(server) {
    if (!sentFor(topicId).texts.includes(server.notes)) {
      latest.current = mergeDraft(server.notes, { text: latest.current, base: base.current });
      setText(latest.current);
      writeDraft(topicId, { text: latest.current, base: server.notes });
    }
    remember(server.notes, server.revision);
  }

  async function send(notes) {
    const { texts } = sentFor(topicId);
    sentFor(topicId).texts = [...texts.filter((sent) => sent !== notes), notes].slice(-REMEMBERED);
    try {
      const answer = await putNotes(topicId, notes, revision.current);
      remember(notes, answer.revision);
    } catch (err) {
      if (!isNotesConflict(err) || err.data.revision === revision.current) throw err;
      takeOver(err.data);
    }
  }

  // One request at a time, so an older text can't arrive last. Repeats for text typed meanwhile.
  async function saveAll(previous) {
    // A previous visit may have saved since this editor loaded the topic.
    if (previous) {
      remember(previous.notes, previous.revision);
      // Without a draft or an edit, show the confirmed text instead of saving a stale copy.
      if (!edited.current) {
        latest.current = previous.notes;
        setText(previous.notes);
      }
    }
    while (latest.current !== saved.current) {
      const notes = latest.current;
      try {
        if (notes.length > MAX_NOTES) {
          throw new Error(`These notes are ${(notes.length - MAX_NOTES).toLocaleString()} characters too long to save.`);
        }
        setStatus('saving');
        await send(notes);
      } catch (err) {
        saved.current = null;
        setError(err.message);
        setStatus('failed');
        return null;
      }
    }
    setError(null);
    setStatus((current) => (current === 'idle' ? current : 'saved'));
    // The topic may have been opened again since, with newer text in the draft.
    if (readDraft(topicId)?.text === saved.current) writeDraft(topicId, null);
    return { notes: saved.current, revision: revision.current };
  }

  function save() {
    clearTimeout(timer.current);
    if (!running.current) {
      const sent = sentFor(topicId);
      const turn = (sent.queue ? sent.queue.then(saveAll) : saveAll()).finally(() => {
        running.current = null;
        if (sent.queue === turn) sent.queue = null;
      });
      running.current = turn.then(Boolean);
      sent.queue = turn;
    }
    return running.current;
  }

  function change(next) {
    edited.current = true;
    setText(next);
    latest.current = next;
    writeDraft(topicId, { text: next, base: base.current });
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
