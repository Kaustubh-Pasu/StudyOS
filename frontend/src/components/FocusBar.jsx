import { useEffect, useRef, useState } from 'react';
import { sendJSON } from '../lib/api';
import { useCourseStyle } from '../lib/courseColor';
import { formatClock } from '../lib/focusClock';
import { useFocus } from '../lib/focusTimer';
import { formatMinutes } from '../lib/format';
import { localToday } from '../lib/today';
import FocusMode from './FocusMode';
import Icon from './Icon';

const NOTICE_TIME = 6000;
const NOT_PLANNED = 404;

// What the timer is doing, and what its main button does next.
function describePhase({ phase, running, round, full }) {
  if (phase === 'break') return { status: 'Break', action: 'Skip break', icon: 'play' };
  if (phase === 'ready') return { status: 'Break over', action: `Start round ${round}`, icon: 'play' };
  if (running) return { status: 'Studying', action: 'Pause', icon: 'pause' };
  return { status: full ? 'Stopped at 12 hours' : 'Paused', action: 'Resume', icon: 'play' };
}

// Finishes the topic before its time is saved: when that fails, the timer is still there.
// `error` belongs to one timer and is gone with it.
function useFinishTopic(onFinished) {
  const { active, finish } = useFocus();
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);

  async function finishTopic() {
    if (busy) return;
    const { task, startedAt } = active;
    const today = localToday();
    const stoppedAt = Date.now();
    setBusy(true);
    setFailure(null);
    try {
      const body = { date: today, taskId: task.id, today };
      await sendJSON('/schedule/complete', 'PATCH', body, 'Failed to finish this topic. Try again.');
      onFinished?.();
      await finish(startedAt, stoppedAt);
    } catch (err) {
      const message = err.status === NOT_PLANNED
        ? 'This topic is no longer in your plan. You can still save the time.'
        : err.message;
      setFailure({ startedAt, message });
    } finally {
      setBusy(false);
    }
  }

  const error = failure?.startedAt === active?.startedAt ? failure?.message : null;
  return { finishTopic, busy, error };
}

function UnsavedSession({ session, onRetry, onDrop }) {
  const [busy, setBusy] = useState(false);

  async function retry() {
    if (busy) return;
    setBusy(true);
    await onRetry(session.startedAt);
    setBusy(false);
  }

  return (
    <div className="focus-unsaved" role="alert">
      <p>
        <strong>{formatMinutes(Math.floor(session.seconds / 60))} on {session.task.conceptName} not saved yet.</strong>{' '}
        {session.error}
      </p>
      <div className="focus-unsaved__actions">
        <button type="button" className="btn-secondary btn-secondary--small" aria-disabled={busy} onClick={retry}>
          {busy ? 'Saving…' : 'Try again'}
        </button>
        <button type="button" className="btn-delete" onClick={() => onDrop(session.startedAt)}>Discard</button>
      </div>
    </div>
  );
}

// The button that had keyboard focus goes away with the timer, so focus returns to the page.
function useFocusReturn(startedAt) {
  const wasRunning = useRef(false);
  useEffect(() => {
    if (!startedAt && wasRunning.current && document.activeElement === document.body) {
      document.querySelector('main')?.focus({ preventScroll: true });
    }
    wasRunning.current = Boolean(startedAt);
  }, [startedAt]);
}

// Floats over every screen while a timer runs, and opens the focus mode. Also says what
// happened to the time of a timer that stopped. `onFinished` runs after a topic was
// finished. `visit` is a new value for every screen that is opened.
export default function FocusBar({ visit, onOpenTopic, onFinished }) {
  const {
    active, pause, resume, finish, unsaved, retryUnsaved, dropUnsaved, notice, clearNotice,
  } = useFocus();
  const courseStyle = useCourseStyle();
  const { finishTopic, busy, error } = useFinishTopic(onFinished);
  const [open, setOpen] = useState(false);
  const startedAt = active?.startedAt;
  useFocusReturn(startedAt);

  // The focus mode belongs to one timer; the next one starts as a bar. It also makes way for
  // a screen that was opened with the command palette.
  useEffect(() => setOpen(false), [startedAt, visit]);

  useEffect(() => {
    if (!notice) return undefined;
    const timeout = setTimeout(clearNotice, NOTICE_TIME);
    return () => clearTimeout(timeout);
  }, [notice]);

  if (!active && !notice && unsaved.length === 0) return null;

  const phase = active && describePhase(active);
  const toggle = active?.running ? pause : resume;

  return (
    <>
      <div className="focus-dock">
        {unsaved.map((session) => (
          <UnsavedSession key={session.startedAt} session={session} onRetry={retryUnsaved} onDrop={dropUnsaved} />
        ))}
        {notice && <p className="focus-notice" role="status"><Icon name="check" />{notice.text}</p>}
        {active && error && !open && <p className="focus-notice focus-notice--error" role="alert">{error}</p>}
        {active && (
          <section className="focus-bar" aria-label="Focus timer" style={courseStyle(active.task.courseId)}>
            <button
              type="button"
              className="focus-bar__open"
              aria-label={`Open focus mode for ${active.task.conceptName}`}
              title="Open focus mode"
              onClick={() => setOpen(true)}
            >
              <span className="course-dot" />
              <span className="focus-bar__text">
                <span className="focus-bar__name">{active.task.conceptName}</span>
                <span className="focus-bar__status">{phase.status}</span>
              </span>
              <span className="focus-bar__time">{formatClock(active.secondsLeft ?? active.elapsedSeconds)}</span>
            </button>
            {!open && <span className="sr-only" role="status">{phase.status}</span>}
            <button
              type="button"
              className="focus-bar__button"
              aria-label={phase.action}
              title={phase.action}
              disabled={active.full}
              onClick={toggle}
            >
              <Icon name={phase.icon} />
            </button>
            <button
              type="button"
              className="focus-bar__button focus-bar__button--save"
              aria-label="Stop and save"
              title="Stop and save"
              onClick={() => finish(startedAt)}
            >
              <Icon name="stop" />
            </button>
            <button
              type="button"
              className="focus-bar__button focus-bar__button--finish"
              aria-label="Finish topic"
              title="Finish topic and save time"
              aria-disabled={busy}
              onClick={finishTopic}
            >
              <Icon name="check" />
            </button>
          </section>
        )}
      </div>
      {active && open && (
        <FocusMode
          active={active}
          phase={phase}
          busy={busy}
          error={error}
          onToggle={toggle}
          onFinishTopic={finishTopic}
          onOpenTopic={onOpenTopic}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
