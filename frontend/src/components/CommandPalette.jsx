import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { requestJSON, sendJSON } from '../lib/api';
import {
  GO_TO,
  OPEN_PALETTE,
  isDialogOpen,
  isTypingTarget,
  paletteItems,
} from '../lib/commands';
import { useFocus } from '../lib/focusTimer';
import { localToday } from '../lib/today';
import { announcePlanChange } from '../lib/useSchedule';
import { addTodo } from '../lib/useTodos';
import Icon from './Icon';
import PaletteHelp from './PaletteHelp';
import PaletteList from './PaletteList';

function keepFocusInside(event, root) {
  if (event.key !== 'Tab' || !root) return;
  const nodes = [...root.querySelectorAll(
    'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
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

function itemKey(item) {
  return `${item.kind}-${item.id}`;
}

// Search for a screen, a topic or an action, from anywhere in the app.
export default function CommandPalette({ onNavigate, onOpenTopic, onAddCourse }) {
  const { start: startFocus } = useFocus();
  const labelId = useId();
  const [open, setOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pickingFocus, setPickingFocus] = useState(false);
  const [topics, setTopics] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [activeKey, setActiveKey] = useState(null); // the chosen row; the first when null
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const openerRef = useRef(null);
  const opening = useRef(0); // counts openings, for requests that finish after the palette closed
  const goArmed = useRef(false);
  const goTimer = useRef(null);
  const today = localToday();

  const items = useMemo(
    () => paletteItems({ query, topics, courses, today, pickingFocus }),
    [query, topics, courses, today, pickingFocus],
  );

  // Kept by key, so results that arrive late don't move the choice to another row.
  const activeItem = items.find((item) => itemKey(item) === activeKey) ?? items[0] ?? null;

  const close = useCallback(() => {
    opening.current += 1;
    setOpen(false);
    setQuery('');
    setPickingFocus(false);
    setActionError(null);
    setBusy(false);
    const opener = openerRef.current;
    openerRef.current = null;
    queueMicrotask(() => opener?.focus?.());
  }, []);

  const openPalette = useCallback(() => {
    openerRef.current = document.activeElement;
    setHelpOpen(false);
    setOpen(true);
    setQuery('');
    setPickingFocus(false);
    setActionError(null);
    setActiveKey(null);
  }, []);

  useEffect(() => {
    window.addEventListener(OPEN_PALETTE, openPalette);
    return () => window.removeEventListener(OPEN_PALETTE, openPalette);
  }, [openPalette]);

  // Topics and courses are read when the palette opens, so a course added since
  // the last visit is found.
  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    Promise.all([
      requestJSON('/topics', { signal: controller.signal }, 'Topics could not be loaded. Screens and actions still work.'),
      requestJSON(`/courses?today=${today}`, { signal: controller.signal }, 'Courses could not be loaded.').catch(() => []),
    ])
      .then(([topicList, courseList]) => {
        if (controller.signal.aborted) return;
        setTopics(Array.isArray(topicList) ? topicList : []);
        setCourses(Array.isArray(courseList) ? courseList : []);
      })
      .catch((err) => {
        if (err.name === 'AbortError' || controller.signal.aborted) return;
        setTopics([]);
        setLoadError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, today]);

  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    return undefined;
  }, [open]);

  useEffect(() => {
    setActiveKey(null);
  }, [query, pickingFocus]);

  useEffect(() => {
    if (!activeItem) return;
    document.getElementById(`palette-${itemKey(activeItem)}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeItem]);

  useEffect(() => {
    function onKey(event) {
      const typing = isTypingTarget(event.target);
      const dialogOpen = isDialogOpen();
      const commandK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';

      if (commandK) {
        event.preventDefault();
        if (open) close();
        else openPalette();
        return;
      }

      if (event.key === 'Escape' && helpOpen) {
        event.preventDefault();
        setHelpOpen(false);
        return;
      }

      if (open || helpOpen || typing || dialogOpen) {
        goArmed.current = false;
        return;
      }

      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        openPalette();
        return;
      }

      if (event.key === '?' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        openerRef.current = document.activeElement;
        setHelpOpen(true);
        return;
      }

      if (event.key === 'g' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        goArmed.current = true;
        clearTimeout(goTimer.current);
        goTimer.current = setTimeout(() => { goArmed.current = false; }, 1000);
        return;
      }

      if (goArmed.current) {
        const screen = GO_TO[event.key];
        goArmed.current = false;
        clearTimeout(goTimer.current);
        if (screen) {
          event.preventDefault();
          onNavigate(screen);
        }
      }
    }

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(goTimer.current);
    };
  }, [open, helpOpen, close, openPalette, onNavigate]);

  // Closes the palette when `work` is done, unless it was closed or opened again meanwhile.
  async function runRequest(work) {
    const mine = opening.current;
    setBusy(true);
    try {
      await work();
      if (opening.current === mine) close();
    } catch (err) {
      if (opening.current !== mine) return;
      setActionError(err.message);
      setBusy(false);
    }
  }

  function moveChoice(step) {
    if (items.length === 0) return;
    const index = items.indexOf(activeItem);
    setActiveKey(itemKey(items[(index + step + items.length) % items.length]));
  }

  async function runItem(item) {
    if (!item || busy) return;
    setActionError(null);

    if (item.kind === 'screen') {
      close();
      onNavigate(item.id);
      return;
    }
    if (item.kind === 'topic') {
      close();
      onOpenTopic(item.id);
      return;
    }
    if (item.kind === 'focus') {
      startFocus({
        id: item.id,
        conceptName: item.name ?? item.label,
        courseId: item.courseId,
        courseName: item.courseName,
      });
      close();
      return;
    }
    if (item.kind === 'action' && item.id === 'add-course') {
      close();
      onAddCourse();
      return;
    }
    if (item.kind === 'action' && item.id === 'focus') {
      setPickingFocus(true);
      setQuery('');
      return;
    }
    if (item.kind === 'action' && item.id === 'replan') {
      await runRequest(async () => {
        await sendJSON('/schedule/generate', 'POST', { today: localToday() }, 'Failed to replan. Try again.');
        announcePlanChange();
      });
      return;
    }
    if (item.kind === 'todo') {
      const { title, dueOn, dueTime, courseId } = item.parsed;
      await runRequest(() => addTodo({ title, dueOn, dueTime, courseId }));
    }
  }

  // Escape goes no further: a window under the palette would close too.
  function onDialogKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    keepFocusInside(event, dialogRef.current);
  }

  function onFieldKey(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveChoice(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveChoice(-1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      runItem(activeItem);
    }
  }

  const placeholder = pickingFocus ? 'Which topic?' : 'Search screens, topics and actions';
  const activeOptionId = activeItem ? `palette-${itemKey(activeItem)}` : undefined;

  return (
    <>
      <button
        type="button"
        className="palette-launch"
        aria-label="Search"
        onClick={openPalette}
      >
        <Icon name="search" />
      </button>

      {helpOpen && <PaletteHelp onClose={() => { setHelpOpen(false); openerRef.current?.focus?.(); }} />}

      {open && (
        <div className="palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelId}
            ref={dialogRef}
            onKeyDown={onDialogKey}
          >
            <h2 id={labelId} className="sr-only">Search</h2>
            <div className="palette__search">
              <Icon name="search" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-label="Search"
                aria-expanded="true"
                aria-controls="palette-list"
                aria-autocomplete="list"
                aria-activedescendant={activeOptionId}
                placeholder={placeholder}
                value={query}
                readOnly={busy}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onFieldKey}
              />
              <button type="button" className="icon-button" onClick={close} aria-label="Close">
                <Icon name="close" />
              </button>
            </div>

            {pickingFocus && (
              <p className="palette__mode">Pick a topic to start a focus timer.</p>
            )}
            {loadError && <p className="palette__error" role="alert">{loadError}</p>}
            {actionError && <p className="palette__error" role="alert">{actionError}</p>}
            {loading && items.length > 0 && (
              <p className="sr-only" role="status">Loading topics</p>
            )}
            {busy && (
              <p className="sr-only" role="status">{pickingFocus ? 'Starting' : 'Working'}</p>
            )}

            <PaletteList
              items={items}
              activeId={activeItem ? itemKey(activeItem) : null}
              loading={loading}
              emptyText={pickingFocus
                ? (topics.length === 0 && !loadError
                  ? 'No topics yet. Add a course to start a timer.'
                  : 'No topic matches that.')
                : 'Nothing matches that. Try a screen, a topic, or add it as a to-do.'}
              onPick={runItem}
            />

            <p className="palette__keys">
              <span>Arrows to move</span>
              <span>Enter to choose</span>
              <span>Esc to close</span>
            </p>
          </div>
        </div>
      )}
    </>
  );
}
