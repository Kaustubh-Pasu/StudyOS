// The one entry point to AI models. Picks the provider chosen in Settings and
// hands the request to its adapter.
const { getProvider } = require('./catalog');
const { ProviderError } = require('./errors');
const {
  readSettings,
  activeProviderId,
  resolveConfig,
  missingField,
} = require('../../lib/settings');

const ADAPTERS = {
  openaiStyle: require('./openaiStyle'),
  anthropic: require('./anthropic'),
  gemini: require('./gemini'),
  ollama: require('./ollama'),
};

const MISSING_FIELD_MESSAGES = {
  apiKey: (label) => `Add your ${label} API key in Settings.`,
  baseUrl: (label) => `Add the ${label} server URL in Settings.`,
  model: (label) => `Choose a model for ${label} in Settings.`,
};

function missingFieldError(config, field) {
  return new ProviderError(MISSING_FIELD_MESSAGES[field](config.label), 400);
}

function adapterFor(config) {
  return ADAPTERS[getProvider(config.id).adapter];
}

async function generateText({ system = '', messages, json = true }) {
  const settings = readSettings();
  const config = resolveConfig(activeProviderId(settings), {}, settings);
  const missing = missingField(config);
  if (missing) throw missingFieldError(config, missing);
  return adapterFor(config).generate({ config, system, messages, json });
}

// `overrides` are unsaved values from the Settings form.
async function listModels(id, overrides) {
  const config = resolveConfig(id, overrides);
  const missing = missingField(config);
  if (missing && missing !== 'model') throw missingFieldError(config, missing);
  return adapterFor(config).listModels({ config });
}

module.exports = { generateText, listModels, missingFieldError };
