import { useState, useEffect } from 'react';
import { API_BASE } from '../lib/api';

const THEME_OPTIONS = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
];

// theme/setTheme come from App (which owns the single useTheme instance) so the
// Settings control and the sidebar toggle share one source of truth.
export default function Settings({ onSaved = () => {}, theme, setTheme = () => {} }) {
  const [hasGeminiKey, setHasGeminiKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  function fetchSettings() {
    setLoading(true);
    setLoadError(null);
    fetch(`${API_BASE}/settings`)
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load settings.');
        return r.json();
      })
      .then((data) => {
        setHasGeminiKey(Boolean(data.hasGeminiKey));
        if (data.model) setModel(data.model);
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchSettings();
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const res = await fetch(`${API_BASE}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geminiApiKey: apiKey.trim(),
          model: model.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save settings.');
      setHasGeminiKey(Boolean(data.hasGeminiKey));
      setApiKey('');
      setSaveSuccess(true);
      onSaved();
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="screen screen--narrow">
      <h1>Settings</h1>
      <p className="subtitle">Manage your appearance and API key.</p>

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

      <div className="card settings-card">
        <h2 className="settings-row-title">Gemini API</h2>
        <p className="settings-row-desc" style={{ marginBottom: 'var(--space-4)' }}>
          {loading
            ? 'Loading settings…'
            : hasGeminiKey
              ? 'A Gemini API key is currently saved.'
              : 'No Gemini API key saved yet. Add one below to enable syllabus parsing and chat.'}
        </p>

        {loadError && (
          <p className="error" role="alert">
            {loadError}
          </p>
        )}

        <form onSubmit={handleSave}>
          <label>
            Gemini API key
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                hasGeminiKey ? 'Enter a new key to replace the saved one' : 'Paste your Gemini API key'
              }
              autoComplete="off"
            />
          </label>

          <label>
            Model <span className="label-hint">(optional)</span>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="gemini-2.5-flash"
            />
          </label>

          {saveError && (
            <p className="error" role="alert">
              {saveError}
            </p>
          )}
          {saveSuccess && <p className="success">Settings saved.</p>}

          <button type="submit" className="btn-primary" disabled={saving || !apiKey.trim()}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </form>
      </div>
    </div>
  );
}
