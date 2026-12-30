import { useState, useEffect, useRef } from 'react';

const CONFIRMATION = 'delete';

export default function DeleteDataPanel({ busy, environmentKeys, onDelete, onCancel, onExport }) {
  const [typed, setTyped] = useState('');
  const headingRef = useRef(null);
  const confirmed = typed.trim().toLowerCase() === CONFIRMATION;

  useEffect(() => headingRef.current.focus(), []);

  function handleSubmit(e) {
    e.preventDefault();
    if (confirmed && !busy) onDelete();
  }

  return (
    <form
      id="delete-panel"
      className="data-panel data-panel--danger"
      aria-labelledby="delete-title"
      onSubmit={handleSubmit}
    >
      <h3 id="delete-title" className="data-panel__title" ref={headingRef} tabIndex={-1}>
        Delete everything?
      </h3>
      <p>
        This removes your courses, plan, progress, study hours, to-dos, notes, recall cards, grades,
        study time and AI settings, including saved API keys. It can&apos;t be undone.
      </p>
      <p>Copies you have already exported stay where you saved them.</p>
      {environmentKeys.length > 0 && (
        <p>
          API keys set in <code>.env</code> or your environment also stay: {environmentKeys.join(', ')}.
          Remove those yourself.
        </p>
      )}
      <button type="button" className="btn-secondary" disabled={busy} onClick={onExport}>
        Export current data first
      </button>

      <label>
        Type {CONFIRMATION} to confirm
        <input
          type="text"
          value={typed}
          disabled={busy}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>

      <div className="data-panel__actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn-primary btn-primary--danger"
          disabled={busy || !confirmed}
        >
          Delete permanently
        </button>
      </div>
    </form>
  );
}
