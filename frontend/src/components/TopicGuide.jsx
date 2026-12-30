import { useId, useState } from 'react';
import { requestJSON } from '../lib/api';
import EmptyState from './EmptyState';
import Icon from './Icon';

function Question({ question, answer }) {
  const [open, setOpen] = useState(false);
  const answerId = useId();
  return (
    <li>
      <p className="topic-guide__question">{question}</p>
      <button
        type="button"
        className="btn-secondary btn-secondary--small"
        aria-expanded={open}
        aria-controls={answerId}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide answer' : 'Show answer'}
      </button>
      <p id={answerId} className="topic-guide__answer" hidden={!open}>{answer}</p>
    </li>
  );
}

function GuideText({ guide }) {
  return (
    <div className="topic-guide">
      <p className="topic-guide__summary">{guide.summary}</p>
      <h3>Key ideas</h3>
      <ul>{guide.keyIdeas.map((idea, i) => <li key={i}>{idea}</li>)}</ul>
      <h3>Example</h3>
      <p className="topic-guide__example">{guide.example}</p>
      {guide.mistakes.length > 0 && (
        <>
          <h3>Common mistakes</h3>
          <ul>{guide.mistakes.map((mistake, i) => <li key={i}>{mistake}</li>)}</ul>
        </>
      )}
      <h3>Check yourself</h3>
      <ol className="topic-guide__questions">
        {guide.questions.map((item, i) => <Question key={`${i} ${item.question}`} {...item} />)}
      </ol>
      <p className="topic-guide__caution">
        Written by AI, which can be wrong. Check it against your course material.
      </p>
    </div>
  );
}

function Writing() {
  return (
    <div className="skeleton-stack">
      <p role="status">Writing your guide. This can take a minute.</p>
      <div className="skeleton topic-page__line" aria-hidden="true" />
      <div className="skeleton topic-page__block" aria-hidden="true" />
    </div>
  );
}

function NoGuide({ aiReady, onWrite }) {
  if (aiReady === null) return <div className="skeleton topic-page__block" aria-hidden="true" />;
  if (!aiReady) {
    return (
      <EmptyState
        inline
        icon="spark"
        title="Guides need an AI provider"
        body="Choose one in Settings to get a short guide and suggested cards for each topic. It can be a free model on your own computer. Everything else here works without it."
      />
    );
  }
  return (
    <EmptyState
      inline
      icon="spark"
      title="No guide yet"
      body="Get the key ideas, a worked example and questions to check yourself. Your notes are used too."
    >
      <button type="button" className="btn-primary" onClick={onWrite}>Write a guide</button>
    </EmptyState>
  );
}

// A guide the AI wrote for this topic. `saveNotes` runs first, so that it sees the latest
// notes, and `onWritten(guide)` stores the result in the page.
export default function TopicGuide({ topic, aiReady, saveNotes, onWritten }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const titleId = useId();
  const { id, guide } = topic;

  async function write() {
    setBusy(true);
    setError(null);
    try {
      await saveNotes();
      const path = `/topics/${encodeURIComponent(id)}/guide`;
      onWritten(await requestJSON(path, { method: 'POST' }, 'Failed to write a guide. Try again.'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card topic-page__guide" aria-labelledby={titleId}>
      <div className="card__head">
        <h2 id={titleId}>Study guide</h2>
        {guide && aiReady && !busy && (
          <button type="button" className="btn-secondary btn-secondary--small" onClick={write}>
            <Icon name="tune" />
            Write a new one
          </button>
        )}
      </div>
      {error && <p className="error topic-page__error" role="alert">{error}</p>}
      {busy && <Writing />}
      {!busy && !guide && <NoGuide aiReady={aiReady} onWrite={write} />}
      {guide && <GuideText guide={guide} />}
    </section>
  );
}
