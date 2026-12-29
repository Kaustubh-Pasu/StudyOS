import { useEffect, useRef, useState } from 'react';
import { requestJSON } from '../lib/api';
import { mayMoveFocus } from '../lib/focus';
import { formatDate, pluralize } from '../lib/format';
import { afterReview, startSession, useRecallQueue, useRecallRefresh } from '../lib/recall';
import EmptyState from './EmptyState';
import Icon from './Icon';
import ProgressBar from './ProgressBar';
import RecallCard from './RecallCard';

function nextVisit(date) {
  return `Your next card is due on ${formatDate(`${date}T12:00:00`)}.`;
}

function Summary({ queue, session, onContinue }) {
  const heading = useRef(null);
  const total = queue.cards.length;
  const remaining = queue.due - total;
  const next = [queue.nextDue, ...Object.values(session.returns)].filter(Boolean).sort()[0];
  const repeats = session.reviews - total;
  useRecallRefresh(onContinue, { summary: true });

  useEffect(() => {
    if (mayMoveFocus(heading.current)) heading.current.focus();
  }, []);

  return (
    <section className="card recall-summary">
      <span className="empty-state__icon"><Icon name="check" /></span>
      <h2 ref={heading} tabIndex={-1}>{remaining ? 'Session complete' : 'All done for today'}</h2>
      <p>
        You reviewed {pluralize(total, 'card')}{repeats > 0 && `, with ${pluralize(repeats, 'extra review')}`}.
      </p>
      <ProgressBar value={100} label="Session progress" />
      {remaining > 0 ? (
        <>
          <p>{remaining} more to recall today.</p>
          <button type="button" className="btn-primary" onClick={onContinue}>Keep going <Icon name="right" /></button>
        </>
      ) : next && <p>{nextVisit(next)}</p>}
    </section>
  );
}

function Session({ queue, onOpenTopic, onContinue }) {
  const [session, setSession] = useState(() => startSession(queue));
  const [ready, setReady] = useState(false);
  const [settingsError, setSettingsError] = useState(null);
  const [card] = session.cards;
  const total = queue.cards.length;
  const done = total - session.cards.length;

  useEffect(() => {
    if (!queue.cards.some((item) => item.kind === 'topic')) return;
    const controller = new AbortController();
    const { signal } = controller;
    requestJSON('/settings', { signal }, 'Could not check AI settings.')
      .then((data) => { if (!signal.aborted) setReady(data.ready); })
      .catch(() => { if (!signal.aborted) setSettingsError('Could not check AI settings. You can still rate your answer.'); });
    return () => controller.abort();
  }, [queue]);

  if (!card) return <Summary queue={queue} session={session} onContinue={onContinue} />;

  return (
    <>
      <div className="recall-progress">
        <ProgressBar value={Math.round(100 * done / total)} label="Session progress" />
        <span aria-live="polite">{done} of {total} done</span>
      </div>
      <RecallCard
        key={session.reviews}
        first={session.reviews === 0}
        card={card}
        ready={ready}
        settingsError={settingsError}
        onOpenTopic={onOpenTopic}
        onRated={(rating, saved) => setSession(afterReview(session, rating, saved))}
        onFinish={() => setSession({ ...session, cards: [] })}
      />
    </>
  );
}

export default function RecallView({ onOpenTopic }) {
  const { queue, error, reload } = useRecallQueue(20);
  useRecallRefresh(queue?.due ? null : reload);
  return (
    <div className="screen screen--narrow recall">
      <div className="screen-head"><h1>Recall</h1></div>
      {error ? (
        <div className="notice">
          <p className="notice__text error" role="alert">{error}</p>
          <button type="button" className="btn-secondary" onClick={reload}>Try again</button>
        </div>
      ) : !queue ? (
        <div role="status" className="skeleton recall-loading">
          <span className="sr-only">Loading recall cards…</span>
        </div>
      ) : queue.due > 0 ? (
        <Session key={queue.key} queue={queue} onOpenTopic={onOpenTopic} onContinue={reload} />
      ) : queue.nextDue ? (
        <EmptyState icon="check" title="All done for today" body={nextVisit(queue.nextDue)} />
      ) : (
        <EmptyState
          icon="recall"
          title="Nothing finished yet"
          body="Finish a topic in your plan. Tomorrow, it will come back here so you can try explaining it from memory."
        />
      )}
    </div>
  );
}
