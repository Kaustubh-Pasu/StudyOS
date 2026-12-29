import { useEffect, useId, useRef, useState } from 'react';
import { requestJSON, sendJSON } from '../lib/api';
import { mayMoveFocus } from '../lib/focus';
import { pluralize } from '../lib/format';
import { localToday } from '../lib/today';
import CardEditor from './CardEditor';
import Icon from './Icon';

// Suggested cards to choose from. `onSave(cards)` rejects when they couldn't be added; the
// choice then stays as it is.
function SuggestedCards({ cards, onSave, onCancel }) {
  const [chosen, setChosen] = useState(() => cards.map(() => true));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const titleRef = useRef(null);
  const titleId = useId();
  const count = chosen.filter(Boolean).length;

  useEffect(() => {
    if (mayMoveFocus(titleRef.current.closest('.topic-page__cards'))) titleRef.current.focus();
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave(cards.filter((_, i) => chosen[i]));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <section className="data-panel topic-page__suggested" aria-labelledby={titleId}>
      <h3 id={titleId} className="data-panel__title" ref={titleRef} tabIndex={-1}>Choose the cards to keep</h3>
      <p>Written by AI, which can be wrong. Read them before you add them.</p>
      <ul className="choice-list">
        {cards.map(({ front, back }, i) => (
          <li key={i}>
            <label className="choice">
              <input
                type="checkbox"
                checked={chosen[i]}
                disabled={busy}
                onChange={() => setChosen((all) => all.map((on, j) => (j === i ? !on : on)))}
              />
              <span>
                {front}
                <span className="choice__note">{back}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="data-panel__actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={busy || count === 0} onClick={save}>
          {busy ? 'Adding…' : `Add ${pluralize(count, 'card')}`}
        </button>
      </div>
    </section>
  );
}

// The topic's recall cards, and suggestions for more when AI is ready.
export default function TopicCards({ topicId, aiReady, saveNotes }) {
  const [suggested, setSuggested] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [added, setAdded] = useState(0); // cards added last
  const [refreshKey, setRefreshKey] = useState(0);
  const suggestRef = useRef(null);
  const returnFocus = useRef(false);
  const titleId = useId();

  // The panel and its focused button are gone, and the button that opened it is back.
  useEffect(() => {
    if (suggested || !returnFocus.current) return;
    returnFocus.current = false;
    suggestRef.current?.focus();
  }, [suggested]);

  async function suggest() {
    setBusy(true);
    setError(null);
    setAdded(0);
    try {
      await saveNotes();
      const path = `/topics/${encodeURIComponent(topicId)}/cards/suggest`;
      const { cards } = await requestJSON(path, { method: 'POST' }, 'Failed to suggest cards. Try again.');
      setSuggested(cards);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function closeSuggested() {
    returnFocus.current = true;
    setSuggested(null);
  }

  async function save(cards) {
    await sendJSON('/cards', 'POST', { conceptId: topicId, cards, today: localToday() }, 'Failed to add these cards. Try again.');
    setAdded(cards.length);
    setRefreshKey((key) => key + 1);
    closeSuggested();
  }

  return (
    <section className="card topic-page__cards" aria-labelledby={titleId}>
      <div className="card__head">
        <h2 id={titleId}>Recall cards</h2>
        {aiReady && !suggested && (
          <button
            type="button"
            className="btn-secondary btn-secondary--small"
            ref={suggestRef}
            disabled={busy}
            onClick={suggest}
          >
            <Icon name="spark" />
            {busy ? 'Thinking…' : 'Suggest cards'}
          </button>
        )}
      </div>
      <p className="topic-page__hint">
        Questions about this topic. They come back in Recall once the topic is finished.
      </p>
      {error && <p className="error topic-page__error" role="alert">{error}</p>}
      <p className="success" role="status">
        {busy && <span className="sr-only">Writing suggestions. This can take a minute.</span>}
        {added > 0 && `Added ${pluralize(added, 'card')}.`}
      </p>
      {suggested && <SuggestedCards cards={suggested} onSave={save} onCancel={closeSuggested} />}
      <CardEditor conceptId={topicId} refreshKey={refreshKey} />
    </section>
  );
}
