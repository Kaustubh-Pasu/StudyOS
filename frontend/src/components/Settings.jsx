import AiProviderSettings from './AiProviderSettings';
import CalendarSettings from './CalendarSettings';
import DataSettings from './DataSettings';
import ReminderSettings from './ReminderSettings';

const THEME_OPTIONS = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
];

// theme/setTheme come from App (which owns the single useTheme instance) so the
// Settings control and the sidebar toggle share one source of truth.
export default function Settings({
  onSaved,
  onDataChanged,
  onDataDeleted,
  onSetup,
  setupDone = false,
  theme,
  setTheme = () => {},
}) {
  return (
    <div className="screen screen--narrow">
      <h1>Settings</h1>
      <p className="subtitle">Your study time, reminders, calendar, AI provider and data.</p>

      <div className="card settings-card">
        <div className="settings-row">
          <div className="settings-row-text">
            <h2 className="settings-row-title">Appearance</h2>
            <p className="settings-row-desc">Choose a theme, or follow your system setting.</p>
          </div>
          <div className="toggle" role="group" aria-label="Theme">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.key}
                type="button"
                className={theme === t.key ? 'active' : ''}
                aria-pressed={theme === t.key}
                onClick={() => setTheme(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {setupDone && (
        <div className="card settings-card">
          <div className="settings-row">
            <div className="settings-row-text">
              <h2 className="settings-row-title">Study time</h2>
              <p className="settings-row-desc">Your study days, daily hours and the pace of each course.</p>
            </div>
            <button type="button" className="btn-secondary" onClick={onSetup}>Change study time</button>
          </div>
        </div>
      )}

      <ReminderSettings />
      <CalendarSettings />
      <AiProviderSettings onSaved={onSaved} />
      <DataSettings onChanged={onDataChanged} onDeleted={onDataDeleted} onSetup={onSetup} />
      <p className="settings-foot">
        StudyOS is open source.{' '}
        <a href="/third-party-licenses.txt" target="_blank" rel="noreferrer">Licenses of the software it uses</a>
      </p>
    </div>
  );
}
