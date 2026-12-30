import { useCourseStyle } from '../lib/courseColor';
import Icon from './Icon';

const ICONS = {
  screen: 'today',
  topic: 'courses',
  action: 'tune',
  focus: 'play',
  todo: 'plus',
};

const SCREEN_ICONS = {
  dashboard: 'today',
  schedule: 'calendar',
  recall: 'recall',
  courses: 'courses',
  progress: 'progress',
  settings: 'settings',
};

function itemIcon(item) {
  if (item.kind === 'screen') return SCREEN_ICONS[item.id] ?? 'today';
  if (item.kind === 'action' && item.id === 'add-course') return 'plus';
  if (item.kind === 'action' && item.id === 'replan') return 'tune';
  if (item.kind === 'action' && item.id === 'focus') return 'play';
  return ICONS[item.kind] ?? 'search';
}

function optionName(item) {
  return item.hint ? `${item.label} ${item.hint}` : item.label;
}

// The matching rows. Keyboard choice stays on the search field; this list only shows it.
export default function PaletteList({ items, activeId, loading, emptyText, onPick }) {
  const courseStyle = useCourseStyle();

  if (loading && items.length === 0) {
    return (
      <div className="palette__status" role="status" aria-label="Loading topics">
        <div className="skeleton" style={{ height: '2.6rem' }} />
        <div className="skeleton" style={{ height: '2.6rem' }} />
        <div className="skeleton" style={{ height: '2.6rem' }} />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <p className="palette__empty">{emptyText}</p>
    );
  }

  return (
    <ul className="palette-list" role="listbox" id="palette-list" aria-label="Results">
      {items.map((item) => {
        const selected = `${item.kind}-${item.id}` === activeId;
        const optionId = `palette-${item.kind}-${item.id}`;
        return (
          <li key={optionId} role="presentation">
            <button
              type="button"
              id={optionId}
              role="option"
              tabIndex={-1}
              aria-selected={selected}
              aria-label={optionName(item)}
              className={`palette-list__row${selected ? ' palette-list__row--active' : ''}`}
              style={item.courseId ? courseStyle(item.courseId) : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(item)}
            >
              <span className={`palette-list__icon${item.courseId ? ' palette-list__icon--course' : ''}`}>
                <Icon name={itemIcon(item)} />
              </span>
              <span className="palette-list__text">
                <span className="palette-list__label">{item.label}</span>
                {item.hint && <span className="palette-list__hint">{item.hint}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
