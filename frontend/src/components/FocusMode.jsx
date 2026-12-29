import { useEffect, useRef, useState } from 'react';
import { useCourseStyle } from '../lib/courseColor';
import { MIN_SECONDS, MODES, formatClock } from '../lib/focusClock';
import { useFocus } from '../lib/focusTimer';
import { formatMinutes } from '../lib/format';
import FocusRing from './FocusRing';
import Icon from './Icon';

// One line under the time: where this round is, or how the time compares with the plan.
function describeTime({ task, mode, phase, round, elapsedSeconds, full }) {
  const studied = Math.floor(elapsedSeconds / 60);
  if (full) return 'One session holds 12 hours at most. Save it to go on.';
  if (phase !== 'focus') return `${formatMinutes(studied)} studied so far`;
  if (MODES[mode].focus) return `Round ${round} · ${formatMinutes(studied)} studied`;
  if (!task.minutes) return 'studied';
  const over = studied - task.minutes;
  return over > 0 ? `${formatMinutes(over)} over the plan` : `of ${formatMinutes(task.minutes)} planned`;
}

// Asks once more in the same button, so keyboard focus stays where it is. The second click
// of a double click is not an answer.
function DiscardButton({ elapsedSeconds, onDiscard }) {
  const [asking, setAsking] = useState(false);

  function handleClick(event) {
    if (elapsedSeconds < MIN_SECONDS || (asking && event.detail < 2)) onDiscard();
    else setAsking(true);
  }

  return (
    <button type="button" className="focus-mode__quiet" onClick={handleClick} onBlur={() => setAsking(false)}>
      {asking ? `Discard ${formatMinutes(Math.floor(elapsedSeconds / 60))}?` : 'Discard'}
    </button>
  );
}

// Moves keyboard focus into the dialog, keeps it there, and gives it back. Escape closes,
// unless another dialog, such as the command palette, is open on top.
function useDialog(dialogRef, onClose) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden'; // the page behind doesn't scroll
    dialog.focus();

    function handleKeyDown(event) {
      const inOther = document.activeElement?.closest('[role="dialog"]') ?? dialog;
      if (inOther !== dialog || event.defaultPrevented) return;
      if (event.key === 'Escape') close.current();
      if (event.key === 'Tab') keepInside(event, dialog);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus();
    };
  }, []);
}

function keepInside(event, dialog) {
  const buttons = [...dialog.querySelectorAll('button:not(:disabled)')];
  const focused = document.activeElement;
  const outside = !buttons.includes(focused);
  const leaving = event.shiftKey ? focused === buttons[0] : focused === buttons.at(-1);
  if (!outside && !leaving) return;
  // From the dialog itself, Tab already goes to its first button.
  if (focused === dialog && !event.shiftKey) return;
  event.preventDefault();
  (event.shiftKey ? buttons.at(-1) : buttons[0]).focus();
}

// The whole screen for one topic: a night sky, a large ring and nothing else to look at.
// `phase` and the handlers come from FocusBar, which shows the same timer.
export default function FocusMode({ active, phase, busy, error, onToggle, onFinishTopic, onOpenTopic, onClose }) {
  const { finish, discard, setMode, sound, toggleSound } = useFocus();
  const courseStyle = useCourseStyle();
  const dialogRef = useRef(null);
  useDialog(dialogRef, onClose);
  const { task, elapsedSeconds, secondsLeft, progress } = active;

  function openTopic() {
    onClose();
    onOpenTopic(task.id);
  }

  return (
    <div
      className={`focus-mode focus-mode--${active.phase}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="focus-mode-title"
      ref={dialogRef}
      tabIndex={-1}
      style={courseStyle(task.courseId)}
    >
      <header className="focus-mode__top">
        <button type="button" className="focus-mode__quiet" onClick={onClose}>
          <Icon name="down" />Minimize
        </button>
        <button type="button" className="focus-mode__quiet" aria-pressed={sound} onClick={toggleSound}>
          <Icon name="bell" />Chime {sound ? 'on' : 'off'}
        </button>
      </header>

      <div className="focus-mode__center">
        <div className="focus-mode__topic">
          {task.courseName && <p className="focus-mode__course"><span className="course-dot" />{task.courseName}</p>}
          <h2 id="focus-mode-title">{task.conceptName}</h2>
        </div>

        <FocusRing progress={progress}>
          <span className="focus-mode__status" aria-live="polite">{phase.status}</span>
          <span className="focus-mode__time" role="timer">{formatClock(secondsLeft ?? elapsedSeconds)}</span>
          <span className="focus-mode__detail">{describeTime(active)}</span>
        </FocusRing>

        <div className="toggle focus-mode__modes" role="group" aria-label="Timer mode">
          {Object.entries(MODES).map(([mode, { label, focus, rest }]) => (
            <button
              key={mode}
              type="button"
              className={active.mode === mode ? 'active' : ''}
              aria-pressed={active.mode === mode}
              aria-label={focus ? `${focus / 60000} minutes of study, ${rest / 60000} minutes of break` : label}
              onClick={() => setMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>

        {error && <p className="focus-mode__error" role="alert">{error}</p>}

        <div className="focus-mode__actions">
          <button type="button" className="btn-primary btn-primary--large" disabled={active.full} onClick={onToggle}>
            <Icon name={phase.icon} />{phase.action}
          </button>
          <button type="button" className="btn-secondary" aria-disabled={busy} onClick={onFinishTopic}>
            <Icon name="check" />{busy ? 'Finishing…' : 'Finish topic'}
          </button>
          <button type="button" className="btn-secondary" onClick={() => finish(active.startedAt)}>
            <Icon name="stop" />Stop and save
          </button>
        </div>
        <p className="focus-mode__hint">
          {elapsedSeconds < MIN_SECONDS ? 'Time is saved from the first full minute.' : 'Stop and save keeps the topic open.'}
        </p>
      </div>

      <footer className="focus-mode__foot">
        <button type="button" className="focus-mode__quiet" onClick={openTopic}>Open topic page</button>
        <DiscardButton elapsedSeconds={elapsedSeconds} onDiscard={() => discard(active.startedAt)} />
      </footer>
    </div>
  );
}
