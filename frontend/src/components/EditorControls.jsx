import Icon from './Icon';

// Buttons shared by the dates and the modules in the course editor.

// Keeps keyboard focus when an item moves: the pressed button, else the opposite one,
// because the pressed one is disabled at the end of the list.
function focusAfterMove(id, direction) {
  return direction === 'up' ? [`${id}-up`, `${id}-down`] : [`${id}-down`, `${id}-up`];
}

// `onMove(step, focusIds)` gets -1 or 1.
export function MoveButtons({ id, name, isFirst, isLast, onMove }) {
  return (
    <div className="move-buttons">
      <button
        type="button"
        id={`${id}-up`}
        className="icon-button"
        aria-label={`Move ${name} up`}
        disabled={isFirst}
        onClick={() => onMove(-1, focusAfterMove(id, 'up'))}
      >
        <Icon name="up" />
      </button>
      <button
        type="button"
        id={`${id}-down`}
        className="icon-button"
        aria-label={`Move ${name} down`}
        disabled={isLast}
        onClick={() => onMove(1, focusAfterMove(id, 'down'))}
      >
        <Icon name="down" />
      </button>
    </div>
  );
}

// One button for both, so it keeps keyboard focus when it changes to Undo. `compact`
// shows × in place of the word.
export function RemoveButton({ name, removed, compact = false, onChange }) {
  const removeLabel = compact ? '×' : 'Remove';
  return (
    <button
      type="button"
      className={`btn-delete${compact ? ' btn-delete--compact' : ''}`}
      aria-label={removed ? `Undo removing ${name}` : `Remove ${name}`}
      onClick={() => onChange(!removed)}
    >
      {removed ? 'Undo' : removeLabel}
    </button>
  );
}
