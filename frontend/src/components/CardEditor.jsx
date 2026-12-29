import { useEffect, useId, useRef, useState } from 'react';
import { requestJSON, sendJSON } from '../lib/api';
import { mayMoveFocus } from '../lib/focus';
import { localToday } from '../lib/today';
import ConfirmPanel from './ConfirmPanel';
import Icon from './Icon';

function CardForm({ draft, setDraft, busy, onCancel, onSave, error }) {
  const question = useRef(null);
  useEffect(() => question.current.focus(), []);

  function submit(event) {
    event.preventDefault();
    onSave();
  }

  return (
    <form className="data-panel" onSubmit={submit}>
      <h3 className="data-panel__title">{draft.id ? 'Edit card' : 'New card'}</h3>
      <label>
        Question
        <textarea
          ref={question} rows={2} maxLength={2000} required disabled={busy}
          value={draft.front} onChange={(event) => setDraft({ ...draft, front: event.target.value })}
        />
      </label>
      <label>
        Answer
        <textarea
          rows={3} maxLength={2000} required disabled={busy}
          value={draft.back} onChange={(event) => setDraft({ ...draft, back: event.target.value })}
        />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="data-panel__actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="btn-primary" disabled={busy || !draft.front.trim() || !draft.back.trim()}>
          {busy ? 'Saving…' : 'Save card'}
        </button>
      </div>
    </form>
  );
}

function useTopicCards(conceptId, refreshKey) {
  const loading = useRef(null);
  const [cards, setCards] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loading.current = controller;
    setLoadError(null);
    requestJSON(`/cards?conceptId=${encodeURIComponent(conceptId)}`, { signal }, 'Could not load your cards.')
      .then((data) => { if (!signal.aborted) setCards(data); })
      .catch((err) => { if (!signal.aborted) setLoadError(err.message); })
      .finally(() => { if (!signal.aborted) loading.current = null; });
    return () => controller.abort();
  }, [conceptId, refreshKey, attempt]);

  function updateList(change) {
    setCards(change);
    // A refresh from suggested cards might still hold the old list.
    if (loading.current) {
      loading.current.abort();
      reload();
    }
  }

  async function saveCard({ id, front, back }) {
    const text = { front: front.trim(), back: back.trim() };
    if (id) {
      const path = `/cards/${encodeURIComponent(id)}`;
      const saved = await sendJSON(path, 'PATCH', text, 'Could not save this card.');
      updateList((list) => list.map((card) => card.id === id ? saved : card));
    } else {
      const body = { conceptId, cards: [text], today: localToday() };
      const [added] = await sendJSON('/cards', 'POST', body, 'Could not add this card.');
      updateList((list) => list.some((card) => card.id === added.id) ? list : [...list, added]);
    }
  }

  async function deleteCard(id) {
    await requestJSON(`/cards/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'Could not delete this card.');
    updateList((list) => list.filter((card) => card.id !== id));
  }

  return { cards, loadError, reload, saveCard, deleteCard };
}

function TopicCards({ conceptId, refreshKey }) {
  const title = useId();
  const panel = useRef(null);
  const addButton = useRef(null);
  const opener = useRef(null);
  const { cards, loadError, reload, saveCard, deleteCard } = useTopicCards(conceptId, refreshKey);
  const [draft, setDraft] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const editing = Boolean(draft || deleting);

  useEffect(() => {
    if (editing || !opener.current) return;
    if (mayMoveFocus(panel.current)) {
      const button = opener.current.isConnected ? opener.current : addButton.current;
      button.focus();
    }
    opener.current = null;
  }, [editing]);

  function close() {
    setError(null);
    setDraft(null);
    setDeleting(null);
  }

  function open(event, card, action) {
    opener.current = event.currentTarget;
    if (action === 'delete') setDeleting(card);
    else setDraft(card);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (deleting) await deleteCard(deleting.id);
      else await saveCard(draft);
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card card-editor" aria-labelledby={title} ref={panel}>
      <div className="card__head">
        <h2 id={title}>Recall cards</h2>
        <button
          type="button" className="btn-secondary btn-secondary--small" ref={addButton}
          disabled={editing || !cards}
          onClick={(event) => open(event, { front: '', back: '' }, 'add')}
        >
          <Icon name="plus" />Add card
        </button>
      </div>
      {loadError ? (
        <div className="notice">
          <p role="alert" className="error notice__text">{loadError}</p>
          <button type="button" className="btn-secondary" onClick={reload}>Try again</button>
        </div>
      ) : !cards && (
        <div role="status" className="skeleton"><span className="sr-only">Loading cards…</span></div>
      )}

      {draft && (
        <CardForm draft={draft} setDraft={setDraft} busy={busy} error={error} onCancel={close} onSave={save} />
      )}
      {deleting && (
        <fieldset disabled={busy}>
          <ConfirmPanel
            title="Delete this card?" danger confirmLabel={busy ? 'Deleting…' : 'Delete card'}
            cancelLabel="Cancel" onCancel={close} onConfirm={save}
          >
            <strong>{deleting.front}</strong>
            <p>This removes the question, answer and review history for this card.</p>
            {error && <p role="alert" className="error">{error}</p>}
          </ConfirmPanel>
        </fieldset>
      )}
      {cards?.length === 0 && !editing && (
        <p className="card-editor__empty">
          This topic comes back for recall after you finish it. Add your own questions to practice specific details.
        </p>
      )}
      {cards?.length > 0 && (
        <ul className="card-editor__list">
          {cards.map((card) => (
            <li key={card.id}>
              <strong>{card.front}</strong>
              <p>{card.back}</p>
              <div className="card-editor__actions">
                <button
                  type="button" className="btn-secondary btn-secondary--small" disabled={editing}
                  aria-label={`Edit "${card.front}"`} onClick={(event) => open(event, card, 'edit')}
                >
                  Edit
                </button>
                <button
                  type="button" className="btn-delete" disabled={editing}
                  aria-label={`Delete "${card.front}"`} onClick={(event) => open(event, card, 'delete')}
                >
                  <Icon name="trash" />Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Changing topics starts a new editor. A refresh of the same topic keeps the draft.
export default function CardEditor({ conceptId, refreshKey }) {
  return <TopicCards key={conceptId} conceptId={conceptId} refreshKey={refreshKey} />;
}
