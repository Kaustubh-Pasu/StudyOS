import { useState } from 'react';
import {
  clearSentToday,
  formatHHMM,
  loadReminderSettings,
  notificationsSupported,
  saveReminderSettings,
  showBrowserNotification,
} from '../lib/reminders';

function readPermission() {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

export default function ReminderSettings() {
  const [settings, setSettings] = useState(() => loadReminderSettings());
  const [permission, setPermission] = useState(readPermission);
  const [status, setStatus] = useState('');
  const [error, setError] = useState(null);

  const supported = notificationsSupported();
  const blocked = permission === 'denied';

  function persist(next) {
    const saved = saveReminderSettings(next);
    setSettings(saved);
  }

  async function ensurePermission() {
    if (!supported) return false;
    const current = Notification.permission;
    setPermission(current);
    if (current === 'granted') return true;
    if (current === 'denied') return false;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      return result === 'granted';
    } catch {
      setError('Could not request notification permission.');
      return false;
    }
  }

  async function handleToggle(field) {
    setStatus('');
    setError(null);
    const nextValue = !settings[field];
    if (nextValue) {
      const granted = await ensurePermission();
      if (!granted) {
        if (Notification.permission === 'default') {
          setError('Allow notifications in your browser to turn on reminders.');
        }
        return;
      }
    }
    persist({ ...settings, [field]: nextValue });
  }

  function handleTimeChange(kind, field, value) {
    setStatus('');
    setError(null);
    persist({ ...settings, [field]: value });
    if (value > formatHHMM(new Date())) {
      clearSentToday(kind);
    }
  }

  async function handleTest() {
    setStatus('');
    setError(null);
    const ok = await showBrowserNotification(
      'StudyOS — Test reminder',
      'Notifications are working while StudyOS is open.',
      'studyos-test'
    );
    if (ok) setStatus('Test notification sent.');
    else setError('Could not send a notification.');
  }

  return (
    <div className="card settings-card">
      <h2 className="settings-row-title">Reminders</h2>
      <p className="settings-row-desc reminder-settings__desc">
        Send a daily study reminder and an evening check-in when work is left. Reminders arrive
        only while StudyOS is open in a tab or running as an installed app.
      </p>

      {!supported && (
        <div className="notice reminder-settings__notice" role="status">
          <div className="notice__text">
            <p className="notice__title">Notifications are not available here</p>
            <p>
              This browser cannot show notifications in a tab. On iPhone or iPad, add StudyOS to
              your Home Screen first.
            </p>
          </div>
        </div>
      )}

      {supported && blocked && (
        <div className="notice notice--warn reminder-settings__notice" role="alert">
          <div className="notice__text">
            <p className="notice__title">Notifications are blocked</p>
            <p>Allow notifications for this site in your browser settings to use reminders.</p>
          </div>
        </div>
      )}

      <div className="reminder-settings__list">
        <div className="reminder-settings__row">
          <label className="choice">
            <input
              type="checkbox"
              checked={settings.dailyEnabled}
              disabled={!supported || blocked}
              onChange={() => handleToggle('dailyEnabled')}
            />
            <span>
              Daily study reminder
              <span className="choice__note">Summarizes topics, recall and to-dos for the day.</span>
            </span>
          </label>
          <label className="reminder-settings__time">
            <span className="sr-only">Daily reminder time</span>
            <input
              type="time"
              value={settings.dailyTime}
              disabled={!supported}
              onChange={(e) => handleTimeChange('daily', 'dailyTime', e.target.value)}
            />
          </label>
        </div>

        <div className="reminder-settings__row">
          <label className="choice">
            <input
              type="checkbox"
              checked={settings.eveningEnabled}
              disabled={!supported || blocked}
              onChange={() => handleToggle('eveningEnabled')}
            />
            <span>
              Evening reminder when work is left
              <span className="choice__note">Checks in only if you still have tasks left today.</span>
            </span>
          </label>
          <label className="reminder-settings__time">
            <span className="sr-only">Evening reminder time</span>
            <input
              type="time"
              value={settings.eveningTime}
              disabled={!supported}
              onChange={(e) => handleTimeChange('evening', 'eveningTime', e.target.value)}
            />
          </label>
        </div>
      </div>

      {supported && permission === 'granted' && (
        <div className="reminder-settings__actions">
          <button type="button" className="btn-secondary btn-secondary--small" onClick={handleTest}>
            Send test notification
          </button>
        </div>
      )}

      {status && (
        <p className="success reminder-settings__feedback" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="error reminder-settings__feedback" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
