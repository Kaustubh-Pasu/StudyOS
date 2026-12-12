import { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../lib/api';
import { courseDotColor } from '../lib/courseColor';
import { localToday } from '../lib/today';

const NAV = [
  { key: 'dashboard', label: 'Today', icon: 'home' },
  { key: 'schedule', label: 'Schedule', icon: 'calendar' },
  { key: 'courses', label: 'Courses', icon: 'layers' },
];

const ICON_PATHS = {
  home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5.5 9.6V20h13V9.6" /></>,
  calendar: <><rect x="3.5" y="4.5" width="17" height="16" rx="2" /><path d="M3.5 9h17M8 3v3M16 3v3" /></>,
  layers: <><path d="M12 3 2.5 8 12 13l9.5-5z" /><path d="M2.5 12 12 17l9.5-5" /><path d="M2.5 16 12 21l9.5-5" /></>,
  settings: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2.3" /><circle cx="8" cy="17" r="2.3" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  rotate: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v4h-4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" /></>,
  moon: <path d="M20 13.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 9.5 9.5z" />,
  auto: <><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" /></>,
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
};

function Icon({ name }) {
  return (
    <svg
      width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

export default function Sidebar({
  view,
  dataVersion,
  setupDone,
  onNavigate,
  onAddCourse,
  onSetup,
  theme,
  onCycleTheme,
}) {
  const [courses, setCourses] = useState([]);
  const [open, setOpen] = useState(false); // mobile drawer
  const asideRef = useRef(null);
  const hamburgerRef = useRef(null);
  const wasOpen = useRef(false);

  // Refetch when the active view changes, or Settings imports or deletes data, so
  // the list reflects adds/deletes.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/courses?today=${localToday()}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setCourses(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, [view, dataVersion]);

  // Close the mobile drawer on Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Move focus into the drawer when it opens; return it to the trigger on close.
  useEffect(() => {
    if (open) asideRef.current?.focus();
    else if (wasOpen.current) hamburgerRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  function go(target) {
    onNavigate(target);
    setOpen(false);
  }

  // setupDone is null until it is known, so the link doesn't change as the app opens.
  const needsSetup = setupDone === false && courses.length > 0;
  const setupLabel = needsSetup ? 'Finish setup' : 'Revisit setup';
  const themeLabel = theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'System';
  const themeIcon = theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'auto';

  return (
    <>
      <button
        ref={hamburgerRef}
        className="sidebar__hamburger"
        aria-label="Open navigation menu"
        aria-expanded={open}
        aria-controls="app-sidebar"
        onClick={() => setOpen(true)}
      >
        <Icon name="menu" />
      </button>

      {open && <div className="drawer-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}

      <aside
        ref={asideRef}
        id="app-sidebar"
        className={`sidebar${open ? ' sidebar--open' : ''}`}
        tabIndex={-1}
        role={open ? 'dialog' : undefined}
        aria-modal={open ? true : undefined}
        aria-label={open ? 'Navigation menu' : undefined}
      >
        <div className="sidebar__brand app-region-drag">
          <span className="sidebar__logo" aria-hidden="true" />
          <span className="sidebar__wordmark">StudyOS</span>
        </div>

        <nav className="sidebar__nav" aria-label="Primary">
          {NAV.map((item) => (
            <button
              key={item.key}
              className={`nav-item${view === item.key ? ' nav-item--active' : ''}`}
              aria-current={view === item.key ? 'page' : undefined}
              aria-label={item.label}
              title={item.label}
              onClick={() => go(item.key)}
            >
              <span className="nav-item__icon"><Icon name={item.icon} /></span>
              <span className="nav-item__label">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar__section">
          <span className="sidebar__eyebrow">Courses</span>
        </div>
        <div className="sidebar__courses">
          {courses.map((c) => (
            <button
              key={c.id}
              className="course-chip"
              onClick={() => go('courses')}
              aria-label={c.name}
              title={c.name}
            >
              <span className="course-chip__dot" style={{ background: courseDotColor(c.id) }} />
              <span className="course-chip__name">{c.name}</span>
            </button>
          ))}
          <button
            className="course-chip course-chip--add"
            onClick={() => { onAddCourse(); setOpen(false); }}
            aria-label="Add course"
            title="Add course"
          >
            <span className="course-chip__dot course-chip__dot--add"><Icon name="plus" /></span>
            <span className="course-chip__name">Add course</span>
          </button>
        </div>

        <div className="sidebar__footer">
          {(setupDone || needsSetup) && (
            <button
              className="nav-item"
              onClick={() => { onSetup(); setOpen(false); }}
              aria-label={setupLabel}
              title={setupLabel}
            >
              <span className="nav-item__icon"><Icon name="rotate" /></span>
              <span className="nav-item__label">{setupLabel}</span>
            </button>
          )}
          <button
            className={`nav-item${view === 'settings' ? ' nav-item--active' : ''}`}
            aria-current={view === 'settings' ? 'page' : undefined}
            aria-label="Settings"
            title="Settings"
            onClick={() => go('settings')}
          >
            <span className="nav-item__icon"><Icon name="settings" /></span>
            <span className="nav-item__label">Settings</span>
          </button>
          <button
            className="nav-item"
            onClick={onCycleTheme}
            aria-label={`Theme: ${themeLabel}. Click to change.`}
            title={`Theme: ${themeLabel}`}
          >
            <span className="nav-item__icon"><Icon name={themeIcon} /></span>
            <span className="nav-item__label">{themeLabel}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
