import { useCallback, useEffect, useState } from 'react';
import { requestJSON } from './api';
import { localToday } from './today';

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
    setQueue(null);
    requestJSON(`/cards/queue?today=${localToday()}&limit=${limit}`, { signal }, 'Could not load recall cards.')
      .then((data) => { if (!signal.aborted) setQueue(data); })
      .catch((err) => { if (!signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [limit, attempt]);

  return { queue, error, reload };
}

export function startSession(queue) {
  return { cards: queue.cards, reviews: 0, returns: {} };
}

// The server has already moved this card to tomorrow. Keep a local copy for
// another try, including fresh intervals but still using the live notes.
export function afterReview(session, rating, saved) {
  const [card, ...cards] = session.cards;
  if (rating === 'again') {
    cards.push({ ...card, intervals: saved.intervals ?? card.intervals, repeat: true });
  }
  return {
    cards,
    reviews: session.reviews + 1,
    returns: { ...session.returns, [card.id]: saved.dueOn },
  };
}
