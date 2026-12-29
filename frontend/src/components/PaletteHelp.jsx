import { useEffect, useRef } from 'react';
import { shortcutList } from '../lib/commands';
import Icon from './Icon';

function keepFocusInside(event, root) {
  if (event.key !== 'Tab' || !root) return;
  const nodes = [...root.querySelectorAll(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )];
  if (nodes.length === 0) return;
  const first = nodes[0];
  const last = nodes.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

// The list of keys the palette and the rest of the app listen for.
export default function PaletteHelp({ onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const opener = document.activeElement;
    dialogRef.current?.querySelector('button')?.focus();
    return () => opener?.focus?.();
  }, []);

  return (
    <div className="palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        className="palette palette--help"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        ref={dialogRef}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          keepFocusInside(event, dialogRef.current);
        }}
      >
        <div className="palette__header">
          <h2>Keyboard shortcuts</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <ul className="palette-help">
          {shortcutList().map((row) => (
            <li key={row.keys} className="palette-help__row">
              <kbd className="palette-help__keys">{row.keys}</kbd>
              <span>{row.does}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
