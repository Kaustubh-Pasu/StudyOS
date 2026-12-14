import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { requestJSON } from '../lib/api';
import { NO_DOCUMENT, addDocument, documentProblem, hasDocument } from '../lib/documents';
import { mayMoveFocus } from '../lib/focus';
import { toPreviewOutline } from '../lib/outline';
import DocumentInput from './DocumentInput';

// Chooses one document and asks what it would add to the course. Nothing is stored.
// `onReading(bool)` says when a read starts, and when it stops without suggestions.
// `onChosen(bool)` says whether the panel holds a file or text.
export default function AddFile({ courseId, draft, disabled, onReading, onChosen, onSuggestions, onClose }) {
  const [chosen, setChosen] = useState(NO_DOCUMENT);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState(null);
  const request = useRef(null); // AbortController of the latest read
  const panelRef = useRef(null);
  const headingRef = useRef(null);
  const readRef = useRef(null);
  const stopRef = useRef(null);
  const focusNext = useRef(null);

  useEffect(() => {
    headingRef.current.focus();
    return () => request.current?.abort();
  }, []);

  const holdsDocument = hasDocument(chosen);
  useEffect(() => {
    onChosen(holdsDocument);
    return () => onChosen(false);
  }, [holdsDocument]);

  // Read and Stop replace each other, which would otherwise lose keyboard focus.
  useLayoutEffect(() => {
    focusNext.current?.current?.focus();
    focusNext.current = null;
  });

  function changeReading(value) {
    if (mayMoveFocus(panelRef.current)) focusNext.current = value ? stopRef : readRef;
    setReading(value);
    onReading(value);
  }

  async function read() {
    const problem = documentProblem(chosen);
    setError(problem);
    if (problem) return;

    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    const body = new FormData();
    addDocument(body, chosen);
    body.append('outline', JSON.stringify(toPreviewOutline(draft)));
    changeReading(true);

    // Stop can come after the answer arrived but before it is handled here, so the
    // signal is checked again after the wait.
    try {
      const suggestions = await requestJSON(
        `/courses/${encodeURIComponent(courseId)}/files/preview`,
        { method: 'POST', body, signal },
        'Failed to read this file. Nothing was changed.'
      );
      if (!signal.aborted) onSuggestions(suggestions);
    } catch (err) {
      if (signal.aborted) return;
      setError(err.message);
      changeReading(false);
    }
  }

  function stop() {
    request.current.abort();
    changeReading(false);
  }

  return (
    <section className="data-panel add-file" aria-labelledby="add-file-title" ref={panelRef}>
      <h2 id="add-file-title" className="data-panel__title" ref={headingRef} tabIndex={-1}>
        Add a file
      </h2>
      <p>
        Slides, notes or a newer syllabus. You choose what to add from it before anything in your
        course changes.
      </p>
      <DocumentInput
        document={chosen}
        onChange={setChosen}
        textPlaceholder="Paste slides, notes or a syllabus here…"
        disabled={disabled || reading}
      />
      {error && <p className="error" role="alert">{error}</p>}
      {/* Stop isn't where Read was, so a double click on Read can't press it. */}
      {reading ? (
        <div className="add-file__reading">
          <button key="stop" type="button" className="btn-secondary" ref={stopRef} onClick={stop}>
            Stop
          </button>
          <p role="status">
            Reading {chosen.mode === 'pdf' ? chosen.file.name : 'the pasted text'}… This can take a
            few minutes with a local model.
          </p>
        </div>
      ) : (
        <div className="data-panel__actions">
          <button type="button" className="btn-secondary" disabled={disabled} onClick={onClose}>
            Close
          </button>
          <button
            key="read"
            type="button"
            className="btn-primary"
            ref={readRef}
            disabled={disabled}
            onClick={read}
          >
            Read
          </button>
        </div>
      )}
    </section>
  );
}
