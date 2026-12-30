const fs = require('fs');
const path = require('path');
const { settingsFilePath } = require('./paths');
const { LEGACY_PROVIDER, PROVIDERS, getProvider } = require('../services/providers/catalog');
const { ProviderError } = require('../services/providers/errors');

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function env(name) {
  return name ? clean(process.env[name]) : '';
}

// Files written before multi-provider support hold a flat Gemini key and model.
function fromLegacy({ geminiApiKey, model }) {
  const gemini = { apiKey: clean(geminiApiKey) };
  if (clean(model)) gemini.model = clean(model);
  return { provider: 'gemini', providers: { gemini } };
}

// Re-read on every call so a change saved in Settings applies immediately.
function readSettings() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(settingsFilePath(), 'utf8'));
  } catch {
    raw = {};
  }
  if (!isObject(raw)) raw = {};
  if (!raw.providers && (raw.geminiApiKey || raw.model)) return fromLegacy(raw);
  return {
    provider: getProvider(raw.provider) ? raw.provider : null,
    providers: isObject(raw.providers) ? raw.providers : {},
  };
}

function writeSettings(settings) {
  const filePath = settingsFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = filePath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(settings, null, 2));
  fs.renameSync(tmpPath, filePath);
}

// Null until a provider is chosen.
function activeProviderId(settings) {
  const candidates = [settings.provider, env('AI_PROVIDER')];
  if (env(getProvider(LEGACY_PROVIDER).env.apiKey)) candidates.push(LEGACY_PROVIDER);
  return candidates.find((id) => getProvider(id)) ?? null;
}

function stripTrailingSlashes(url) {
  return clean(url).replace(/\/+$/, '');
}

function normalizeBaseUrl(value) {
  const url = stripTrailingSlashes(value);
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
    throw new ProviderError('Server URL must start with http:// or https://.', 400);
  }
  const { username, password } = new URL(url);
  if (username || password || /[?#]/.test(url)) {
    throw new ProviderError("Server URL can't contain a username, password, ? or #.", 400);
  }
  return url;
}

function sameOrigin(a, b) {
  if (a === b) return true;
  return URL.canParse(a) && URL.canParse(b) && new URL(a).origin === new URL(b).origin;
}

// Returns the URL to use plus the URLs the saved and environment keys belong to.
function resolveUrls(provider, saved, override) {
  const envUrl = stripTrailingSlashes(env(provider.env.baseUrl)) || provider.baseUrl;
  if (!provider.urlEditable) {
    return { baseUrl: provider.baseUrl, savedUrl: provider.baseUrl, envUrl: provider.baseUrl };
  }
  const savedUrl = stripTrailingSlashes(saved.baseUrl) || envUrl;
  if (override === undefined) return { baseUrl: savedUrl, savedUrl, envUrl };
  const baseUrl = clean(override) ? normalizeBaseUrl(override) : envUrl;
  return { baseUrl, savedUrl, envUrl };
}

// A key is only ever sent to the server it was configured for, so changing the
// server URL can't leak a stored key to another host.
function resolveApiKey(provider, saved, override, urls) {
  if (provider.keyMode === 'none') return '';
  if (clean(override)) return clean(override);
  if (clean(saved.apiKey) && sameOrigin(urls.baseUrl, urls.savedUrl)) return clean(saved.apiKey);
  return sameOrigin(urls.baseUrl, urls.envUrl) ? env(provider.env.apiKey) : '';
}

function resolveModel(provider, saved, override) {
  const explicit = override === undefined ? clean(saved.model) : clean(override);
  const envModel = env('AI_PROVIDER') === provider.id ? env('AI_MODEL') : '';
  return explicit || envModel || env(provider.env.model) || provider.defaultModel;
}

// Works out a provider's effective settings: overrides, then saved values, then
// the environment, then the catalog default. A blank key override keeps the
// saved key; a blank URL or model override falls back to the default.
function resolveConfig(id, overrides = {}, settings = readSettings()) {
  const provider = getProvider(id);
  const saved = isObject(settings.providers[id]) ? settings.providers[id] : {};
  const urls = resolveUrls(provider, saved, overrides.baseUrl);
  return {
    id,
    label: provider.label,
    apiKey: resolveApiKey(provider, saved, overrides.apiKey, urls),
    baseUrl: urls.baseUrl,
    model: resolveModel(provider, saved, overrides.model),
  };
}

// The providers whose key is set outside StudyOS, which it therefore can't delete.
function environmentKeyLabels() {
  return PROVIDERS.filter((provider) => env(provider.env.apiKey)).map(({ label }) => label);
}

function missingField(config) {
  const provider = getProvider(config.id);
  if (provider.keyMode === 'required' && !config.apiKey) return 'apiKey';
  if (provider.urlEditable && !config.baseUrl) return 'baseUrl';
  if (!config.model) return 'model';
  return null;
}

module.exports = {
  readSettings,
  writeSettings,
  activeProviderId,
  resolveConfig,
  missingField,
  environmentKeyLabels,
  normalizeBaseUrl,
};
