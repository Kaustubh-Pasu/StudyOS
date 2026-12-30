import { useCallback, useEffect, useRef, useState } from 'react';
import { requestJSON } from './api';
import { localToday, useToday } from './today';
import { PLAN_CHANGED } from './useSchedule';

export const RATINGS = ['again', 'hard', 'good', 'easy'];

export function useRecallQueue(limit) {
  const [queue, setQueue] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((previous) => previous + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(null);
    requestJSON(`/cards/queue?today=${localToday()}&limit=${limit}`, { signal }, 'Could not load recall cards.')
      .then((data) => { if (!signal.aborted) setQueue({ ...data, key: attempt }); })
      .catch((err) => {
        if (signal.aborted) return;
        setQueue(null);
        setError(err.message);
      });
    return () => controller.abort();
  }, [limit, attempt]);

  return { queue, error, reload };
}

// Only idle screens refresh. A summary stays put on a same-day return.
export function useRecallRefresh(reload, { summary = false } = {}) {
  const today = useToday();
  const previousDay = useRef(today);

  useEffect(() => {
    const newDay = previousDay.current !== today;
    previousDay.current = today;
    if (!reload) return;
    if (newDay) reload();

    function onReturn() {
      // useToday handles a change of day, including while the tab was asleep.
      if (!summary && !document.hidden && localToday() === today) reload();
    }
    window.addEventListener(PLAN_CHANGED, reload);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener(PLAN_CHANGED, reload);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [reload, summary, today]);
}

export function startSession(queue) {
  return { cards: queue.cards, reviews: 0, returns: {} };
}

// The server has already moved this card to tomorrow. Keep a local copy for
// another try with the new schedule and intervals.
export function afterReview(session, rating, saved) {
  const [card, ...cards] = session.cards;
  if (rating === 'again') {
    cards.push({ ...card, ...saved, repeat: true });
  }
  return {
    cards,
    reviews: session.reviews + 1,
    returns: { ...session.returns, [card.id]: saved.dueOn },
  };
}
