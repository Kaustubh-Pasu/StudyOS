import { useCourseStyle } from '../lib/courseColor';
import Icon from './Icon';
import Logo from './Logo';

const NAV = [
  { key: 'dashboard', label: 'Today', icon: 'today' },
  { key: 'schedule', label: 'Schedule', icon: 'calendar' },
  { key: 'recall', label: 'Recall', icon: 'recall' },
  { key: 'courses', label: 'Courses', icon: 'courses' },
  { key: 'progress', label: 'Progress', icon: 'progress' },
];

const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K';

const THEMES = {
  system: { label: 'System', icon: 'auto' },
  light: { label: 'Light', icon: 'sun' },
  dark: { label: 'Dark', icon: 'moon' },
};

function NavItem({ icon, label, active = false, onClick, className = '', title = label, ariaLabel = label }) {
  return (
    <button
      type="button"
      className={`nav-item${active ? ' nav-item--active' : ''} ${className}`.trim()}
      aria-current={active ? 'page' : undefined}
      aria-label={ariaLabel}
      title={title}
      onClick={onClick}
    >
      <Icon name={icon} />
      <span className="nav-item__label">{label}</span>
    </button>
  );
}

// The main navigation. On a phone, index.css turns it into a bar at the bottom of the
// screen, without the course list, the setup link and the theme, which are all in Settings
// or Courses too.
export default function Sidebar({ view, courses, setupDone, onSearch, onNavigate, onAddCourse, onSetup, theme, onCycleTheme }) {
  const courseStyle = useCourseStyle();
  // setupDone is null until it is known, so the link doesn't change as the app opens.
  const needsSetup = setupDone === false && courses.length > 0;
  const setupLabel = needsSetup ? 'Finish setup' : 'Revisit setup';
  const { label: themeLabel, icon: themeIcon } = THEMES[theme] ?? THEMES.system;

  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        <Logo />
        <span className="sidebar__wordmark">StudyOS</span>
      </div>

      <button type="button" className="sidebar__search" aria-label="Search" title="Search (⌘K or Ctrl+K)" onClick={onSearch}>
        <Icon name="search" />
        <span className="nav-item__label">Search or add</span>
        <kbd>{SHORTCUT}</kbd>
      </button>

      <nav className="sidebar__nav" aria-label="Primary">
        {NAV.map(({ key, label, icon }) => (
          <NavItem key={key} label={label} icon={icon} active={view === key} onClick={() => onNavigate(key)} />
        ))}
      </nav>

      <div className="sidebar__courses">
        <h2 className="sidebar__heading">Your courses</h2>
        {courses.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            className="course-chip"
            style={courseStyle(id)}
            onClick={() => onNavigate('courses')}
            aria-label={name}
            title={name}
          >
            <span className="course-dot" />
            <span className="course-chip__name">{name}</span>
          </button>
        ))}
        <NavItem
          className="nav-item--add"
          label="Add course"
          icon="plus"
          active={view === 'create'}
          onClick={onAddCourse}
        />
      </div>

      <div className="sidebar__footer">
        {(setupDone || needsSetup) && (
          <NavItem className="nav-item--wide-only" label={setupLabel} icon="tune" onClick={onSetup} />
        )}
        <NavItem
          label="Settings"
          icon="settings"
          active={view === 'settings'}
          onClick={() => onNavigate('settings')}
        />
        <NavItem
          className="nav-item--wide-only"
          label={themeLabel}
          icon={themeIcon}
          title={`Theme: ${themeLabel}`}
          ariaLabel={`Theme: ${themeLabel}. Click to change.`}
          onClick={onCycleTheme}
        />
      </div>
    </aside>
  );
}
