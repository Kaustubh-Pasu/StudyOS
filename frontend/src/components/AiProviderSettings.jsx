import { useState, useEffect, useRef } from 'react';
import { requestJSON, sendJSON } from '../lib/api';

const EMPTY_FORM = { provider: '', baseUrl: '', apiKey: '', model: '' };

function formFor(provider) {
  return { provider: provider.id, baseUrl: provider.baseUrl, apiKey: '', model: provider.model };
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function missingRequiredField(provider, form, keepsSavedKey) {
  if (provider.keyMode === 'required' && !form.apiKey.trim() && !keepsSavedKey) return true;
  if (provider.urlEditable && !form.baseUrl.trim()) return true;
  return !form.model.trim();
}

// Only the fields this provider uses. A blank key is left out, which tells the
// server to keep the saved one.
function requestBody(provider, form) {
  const body = { provider: provider.id };
  if (provider.urlEditable) body.baseUrl = form.baseUrl.trim();
  if (form.apiKey.trim()) body.apiKey = form.apiKey.trim();
  return body;
}

export default function AiProviderSettings({ onSaved = () => {} }) {
  const [providers, setProviders] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [models, setModels] = useState(null); // null until loaded
  const [busy, setBusy] = useState(null); // 'models' | 'save' | null
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  // Counts provider switches, so an answer for the previous one can be ignored.
  const selectionRef = useRef(0);

  function applySettings(data) {
    setProviders(data.providers);
    const active = data.providers.find((p) => p.id === data.provider);
    setForm(active ? formFor(active) : EMPTY_FORM); // nothing is chosen on a first run
  }

  useEffect(() => {
    requestJSON('/settings', undefined, 'Failed to load settings.')
      .then(applySettings)
      .catch((err) => setError(err.message));
  }, []);

  const provider = providers.find((p) => p.id === form.provider);

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setSaved(false);
  }

  function handleProviderChange(id) {
    selectionRef.current += 1;
    setForm(formFor(providers.find((p) => p.id === id)));
    setModels(null);
    setBusy(null);
    setError(null);
    setSaved(false);
  }

  // Runs a request for the selected provider, dropping its result if the user
  // has since picked another one.
  async function run(action, request, onSuccess) {
    const selection = selectionRef.current;
    const isCurrent = () => selection === selectionRef.current;
    setBusy(action);
    setError(null);
    setSaved(false);
    try {
      const data = await request();
      if (isCurrent()) onSuccess(data);
    } catch (err) {
      if (isCurrent()) setError(err.message);
    } finally {
      if (isCurrent()) setBusy(null);
    }
  }

  function handleLoadModels() {
    setModels(null);
    run(
      'models',
      () =>
        sendJSON('/settings/models', 'POST', requestBody(provider, form), 'Failed to load models.'),
      (data) => setModels(data.models)
    );
  }

  function handleSave(e) {
    e.preventDefault();
    const body = { ...requestBody(provider, form), model: form.model.trim() };
    run(
      'save',
      () => sendJSON('/settings', 'PUT', body, 'Failed to save settings.'),
      (data) => {
        applySettings(data);
        setSaved(true);
        onSaved();
      }
    );
  }

  const serverChanged =
    provider?.urlEditable && originOf(form.baseUrl) !== originOf(provider.baseUrl);
  const keepsSavedKey = Boolean(provider?.hasKey && !serverChanged);
  const errorMessage = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );

  return (
    <div className="card settings-card">
      <h2 className="settings-row-title">AI provider</h2>
      <p className="settings-row-desc" style={{ marginBottom: 'var(--space-4)' }}>
        Used to read your files and photos, for chat, and for the study help you ask for on a topic.
        Hosted providers receive those files and messages, the names and dates in your course, and
        the notes and answers of a topic you ask about, on their servers.
      </p>

      {providers.length > 0 && (
        <form onSubmit={handleSave}>
          <label>
            Provider
            <select
              value={form.provider}
              disabled={busy === 'save'}
              onChange={(e) => handleProviderChange(e.target.value)}
            >
              {!provider && <option value="" disabled>Choose a provider</option>}
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          {provider?.urlEditable && (
            <label>
              Server URL
              <input
                type="text"
                value={form.baseUrl}
                onChange={(e) => updateField('baseUrl', e.target.value)}
                placeholder="https://example.com/v1"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}

          {provider && provider.keyMode !== 'none' && (
            <label>
              <span>
                API key
                {provider.keyMode === 'optional' && <span className="label-hint"> (optional)</span>}
              </span>
              <input
                type="password"
                value={form.apiKey}
                onChange={(e) => updateField('apiKey', e.target.value)}
                placeholder={
                  keepsSavedKey ? 'Saved. Enter a new key to replace it' : 'Paste your API key'
                }
                autoComplete="off"
              />
            </label>
          )}
          {provider?.hasKey && serverChanged && (
            <p className="settings-row-desc">
              The saved key won&apos;t be used with a different server.
            </p>
          )}

          {provider && (
            <div className="model-row">
              <label>
                Model
                <input
                  type="text"
                  list="ai-models"
                  value={form.model}
                  onChange={(e) => updateField('model', e.target.value)}
                  placeholder="Load models, or type a name"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <datalist id="ai-models">
                {(models || []).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy !== null}
                onClick={handleLoadModels}
              >
                {busy === 'models' ? 'Loading…' : 'Load models'}
              </button>
            </div>
          )}
          {models && (
            <p className="settings-row-desc" role="status">
              {models.length === 0
                ? 'No models found.'
                : `Found ${models.length} model${models.length === 1 ? '' : 's'}.`}
            </p>
          )}

          <button
            type="submit"
            className="btn-primary"
            disabled={!provider || busy !== null || missingRequiredField(provider, form, keepsSavedKey)}
          >
            {busy === 'save' ? 'Saving…' : 'Save'}
          </button>
          {errorMessage}
          {saved && <p className="success">Settings saved.</p>}
        </form>
      )}

      {providers.length === 0 && errorMessage}
    </div>
  );
}
