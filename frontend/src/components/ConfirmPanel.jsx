import { useEffect, useId, useRef } from 'react';

// Asks for confirmation inside the page. `children` say what will happen.
export default function ConfirmPanel({
  title,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
  children,
}) {
  const titleId = useId();
  const headingRef = useRef(null);

  useEffect(() => headingRef.current.focus(), []);

  return (
    <section
      className={`data-panel${danger ? ' data-panel--danger' : ''}`}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className="data-panel__title" ref={headingRef} tabIndex={-1}>
        {title}
      </h2>
      {children}
      <div className="data-panel__actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn-primary${danger ? ' btn-primary--danger' : ''}`}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </section>
  );
}
