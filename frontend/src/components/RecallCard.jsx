import { useEffect, useRef, useState } from 'react';
import { sendJSON } from '../lib/api';
import { useCourseStyle } from '../lib/courseColor';
import { mayMoveFocus } from '../lib/focus';
import { RATINGS } from '../lib/recall';
import { localToday } from '../lib/today';
import Icon from './Icon';

const VERDICTS = { solid: 'Solid answer', partial: 'Partly there', off: 'Worth another look' };

function Feedback({ feedback }) {
  return (
    <section className="recall-feedback" aria-live="polite">
      <h3><Icon name="spark" />{VERDICTS[feedback.verdict]}</h3>
      {feedback.right.length > 0 && (
        <>
          <strong>What you got right</strong>
          <ul>{feedback.right.map((point, index) => <li key={index}>{point}</li>)}</ul>
        </>
      )}
      {feedback.missing.length > 0 && (
        <>
          <strong>What to revisit</strong>
          <ul>{feedback.missing.map((point, index) => <li key={index}>{point}</li>)}</ul>
        </>
      )}
      <p>{feedback.tip}</p>
      <small>AI can be wrong. Check against your notes.</small>
    </section>
  );
}

function Ratings({ intervals, saving, onRate }) {
  return (
    <div role="group" aria-label="How well did you remember?" className="recall-ratings">
      {RATINGS.map((rating, index) => (
        <button
          type="button"
          key={rating}
          className="btn-secondary recall-rating"
          aria-keyshortcuts={String(index + 1)}
          disabled={Boolean(saving)}
          onClick={() => onRate(rating)}
        >
          <span><kbd aria-hidden="true">{index + 1}</kbd>{rating[0].toUpperCase() + rating.slice(1)}</span>
          <small>{saving === rating ? 'Saving…' : intervals[rating]}</small>
        </button>
      ))}
    </div>
  );
}

// A new instance for each turn, including a second look at the same card.
// A late answer check therefore cannot appear under a different question.
export default function RecallCard({ card, first, ready, settingsError, onOpenTopic, onRated, onFinish }) {
  const courseStyle = useCourseStyle();
  const panel = useRef(null);
  const question = useRef(null);
  const comparison = useRef(null);
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const topic = card.kind === 'topic';
  const canCheck = topic && Boolean(answer.trim());
  const offerCheck = canCheck && ready && !feedback;

  useEffect(() => {
    // Navigation stays mounted, and Space would activate the last button again.
    const onNavigation = first && !revealed && document.activeElement?.closest('.sidebar, .palette-launch');
    if (!onNavigation && !mayMoveFocus(panel.current)) return;
    const target = revealed ? comparison.current : question.current;
    target.focus();
  }, [first, revealed]);

  async function checkAnswer() {
    setRevealed(true);
    setChecking(true);
    setCheckError(null);
    try {
      const path = `/topics/${encodeURIComponent(card.conceptId)}/check`;
      setFeedback(await sendJSON(path, 'POST', { answer: answer.trim() }, 'Could not check your answer. Try again.'));
    } catch (err) {
      setCheckError(err.message);
    } finally {
      setChecking(false);
    }
  }

  async function rate(rating) {
    if (!revealed || saving) return;
    setSaving(rating);
    setSaveError(null);
    try {
      const path = `/cards/${encodeURIComponent(card.id)}/review`;
      const { reps, lapses, dueOn } = card;
      const body = { rating, today: localToday(), seen: { reps, lapses, dueOn } };
      const saved = await sendJSON(path, 'POST', body, 'Could not save this rating. Try again.');
      onRated(saved.rating ?? rating, saved);
    } catch (err) {
      if (err.status === 409 && err.data?.rating) {
        onRated(err.data.rating, err.data);
        return;
      }
      setSaveError(err.message);
      setSaving(null);
    }
  }

  useEffect(() => {
    function shortcut(event) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (document.querySelector('dialog[open], [role="dialog"]:not([hidden]), [aria-modal="true"]:not([hidden])')) return;
      const target = event.target;
      if (target.isContentEditable || target.closest?.('textarea, input, select, [role="textbox"]')) return;
      if (!revealed && event.key === ' ' && !target.closest?.('a, button')) {
        event.preventDefault();
        setRevealed(true);
      } else if (revealed && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        rate(RATINGS[Number(event.key) - 1]);
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  return (
    <article className="card recall-card" ref={panel}>
      <div className="recall-card__head">
        <span className="recall-course" style={courseStyle(card.courseId)}>
          <span className="course-dot" />{card.courseName}
        </span>
        {card.repeat && <span className="badge">Another try</span>}
        {onOpenTopic && (
          <button
            type="button" className="btn-secondary btn-secondary--small"
            onClick={() => onOpenTopic(card.conceptId)} disabled={Boolean(saving)}
          >
            Open topic <Icon name="right" />
          </button>
        )}
      </div>
      <div className="recall-question">
        {!topic && <p>{card.conceptName}</p>}
        <h2 ref={question} tabIndex={-1}>{card.front}</h2>
      </div>

      {revealed ? (
        <div className="recall-comparison" ref={comparison} tabIndex={-1}>
          {answer.trim() && <div><h3>Your answer</h3><p>{answer}</p></div>}
          <div>
            <h3>{topic ? 'Your notes' : 'Answer'}</h3>
            <p>{card.back || 'No notes yet. How much could you explain without looking it up?'}</p>
          </div>
        </div>
      ) : (
        <label>
          Your answer (optional)
          <textarea
            rows={3} placeholder="Write what you remember…" value={answer}
            onChange={(event) => setAnswer(event.target.value)}
          />
        </label>
      )}

      {feedback && <Feedback feedback={feedback} />}
      {canCheck && settingsError && <p className="error" role="alert">{settingsError}</p>}
      {checkError && <p className="error" role="alert">{checkError}</p>}
      {(!revealed || offerCheck) && (
        <div className="recall-actions">
          {!revealed && (
            <button type="button" className="btn-primary btn-primary--large" aria-keyshortcuts="Space" onClick={() => setRevealed(true)}>
              Reveal answer <kbd aria-hidden="true">Space</kbd>
            </button>
          )}
          {offerCheck && (
            <button type="button" className="btn-secondary" onClick={checkAnswer} disabled={checking || Boolean(saving)}>
              <Icon name="spark" />{checking ? 'Checking…' : 'Check my answer'}
            </button>
          )}
        </div>
      )}

      {revealed && (
        <div className="recall-grading">
          <h3>How well did you remember?</h3>
          <Ratings intervals={card.intervals} saving={saving} onRate={rate} />
          {saveError && <p className="error" role="alert">{saveError}</p>}
          <p className="recall-hint">Choose Again to try this card once more this session.</p>
        </div>
      )}
      {card.repeat && (
        <div className="recall-actions">
          <p className="recall-hint">Only repeats left. These cards will come back tomorrow.</p>
          <button type="button" className="btn-secondary btn-secondary--small" disabled={Boolean(saving)} onClick={onFinish}>
            Finish for now
          </button>
        </div>
      )}
    </article>
  );
}
