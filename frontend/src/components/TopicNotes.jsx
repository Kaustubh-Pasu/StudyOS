import { useId } from 'react';

const STATUS_TEXT = { idle: '', waiting: 'Not saved yet', saving: 'Saving…', saved: 'Saved', failed: 'Not saved' };

// `notes` comes from useNotes. The status isn't announced to screen readers, since it changes
// with every pause in typing. A failure is.
export default function TopicNotes({ notes }) {
  const { text, status, error, change, save } = notes;
  const titleId = useId();
  return (
    <section className="card topic-page__notes" aria-labelledby={titleId}>
      <div className="card__head">
        <h2 id={titleId}>Notes</h2>
        <span className={`topic-page__saved topic-page__saved--${status}`}>{STATUS_TEXT[status]}</span>
      </div>
      <textarea
        aria-labelledby={titleId}
        placeholder="Write it in your own words: what it means, an example, what confused you."
        value={text}
        onChange={(e) => change(e.target.value)}
        onBlur={save}
      />
      {error && (
        <div className="topic-page__failed">
          <p className="error" role="alert">{error} Your text is still here.</p>
          <button type="button" className="btn-secondary btn-secondary--small" onClick={save}>Save again</button>
        </div>
      )}
    </section>
  );
}
