const express = require('express');
const { PROVIDERS, getProvider } = require('../services/providers/catalog');
const { ProviderError } = require('../services/providers/errors');
const { listModels, missingFieldError } = require('../services/providers');
const {
  readSettings,
  writeSettings,
  activeProviderId,
  resolveConfig,
  missingField,
} = require('../lib/settings');

const router = express.Router();

const FIELDS = ['apiKey', 'baseUrl', 'model'];

// What the Settings screen needs to know. `provider` is null until one is chosen. Reports whether a key exists, never
// the key itself.
function describeSettings() {
  const settings = readSettings();
  const activeId = activeProviderId(settings);
  const configs = PROVIDERS.map(({ id }) => resolveConfig(id, {}, settings));
  return {
    provider: activeId,
    ready: activeId !== null && missingField(configs.find((c) => c.id === activeId)) === null,
    providers: configs.map(({ id, label, apiKey, baseUrl, model }) => {
      const { keyMode, urlEditable } = getProvider(id);
      return { id, label, keyMode, hasKey: Boolean(apiKey), urlEditable, baseUrl, model };
    }),
  };
}

function parseForm(body) {
  const { provider, ...rest } = body || {};
  if (!getProvider(provider)) throw new ProviderError('Unknown AI provider.', 400);
  const values = {};
  for (const field of FIELDS) {
    if (rest[field] === undefined) continue;
    if (typeof rest[field] !== 'string') {
      throw new ProviderError(`${field} must be a string.`, 400);
    }
    values[field] = rest[field].trim();
  }
  return { id: provider, values };
}

// The values to store for a provider. Only what the user chose is stored, so a
// later change to a default or environment variable still takes effect. The
// exception is a key's server URL, which must stay with the key.
function valuesToStore(id, saved = {}, values, config) {
  const { urlEditable } = getProvider(id);
  const stored = { ...saved, ...values };
  // A blank key means "keep the saved one", unless it belongs to another server.
  if (!values.apiKey) stored.apiKey = config.apiKey === saved.apiKey ? saved.apiKey : '';

  const defaults = resolveConfig(id, { baseUrl: '', model: '' });
  const keepUrl = urlEditable && (stored.apiKey || config.baseUrl !== defaults.baseUrl);
  stored.baseUrl = keepUrl ? config.baseUrl : '';
  if (stored.model === defaults.model) stored.model = '';
  return Object.fromEntries(Object.entries(stored).filter(([, value]) => value));
}

function sendError(res, err, fallback) {
  if (err instanceof ProviderError) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error('Settings error:', err);
  return res.status(500).json({ error: fallback });
}

// GET /settings — the active provider and each provider's saved values.
router.get('/', (_req, res) => {
  try {
    res.json(describeSettings());
  } catch (err) {
    sendError(res, err, 'Failed to read settings.');
  }
});

// PUT /settings — save one provider's values and make it the active provider.
router.put('/', (req, res) => {
  try {
    const { id, values } = parseForm(req.body);
    const settings = readSettings();
    const config = resolveConfig(id, values, settings);
    const missing = missingField(config);
    if (missing) throw missingFieldError(config, missing);

    const stored = valuesToStore(id, settings.providers[id], values, config);
    writeSettings({ provider: id, providers: { ...settings.providers, [id]: stored } });
    res.json(describeSettings());
  } catch (err) {
    sendError(res, err, 'Failed to save settings.');
  }
});

// POST /settings/models — list a provider's models using unsaved form values.
router.post('/models', async (req, res) => {
  try {
    const { id, values } = parseForm(req.body);
    res.json({ models: await listModels(id, values) });
  } catch (err) {
    sendError(res, err, 'Failed to load models.');
  }
});

module.exports = router;
