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

// Null until a provider is chosen.
function activeConfig() {
  const settings = readSettings();
  const id = activeProviderId(settings);
  return id && resolveConfig(id, {}, settings);
}

// A text-only model can answer from the prompt alone and invent a course, so nothing is
// sent unless the provider says that the model reads images.
async function requireImageSupport(config) {
  const supported = await adapterFor(config).readsImages({ config }).catch(() => undefined);
  if (supported === true) return;
  if (supported === false) {
    throw new ProviderError(
      `${config.model} can't read images. Choose a model that can in Settings, or paste the text instead.`,
      400
    );
  }
  const update = getProvider(config.id).urlEditable ? `, update ${config.label} if it is old,` : '';
  throw new ProviderError(
    "StudyOS couldn't check whether this model reads images. " +
      `Check the connection in Settings${update} and try again, or paste the text instead.`
  );
}

// The provider refused a request with images for a reason of its own.
function explainImageRefusal(err) {
  if (err.providerStatus !== 400) return err;
  const advice = 'This model may not read images. Try another model, or paste the text instead.';
  return new ProviderError(`${err.message.replace(/\.?$/, '.')} ${advice}`, err.status);
}

async function generateText({ system = '', messages, json = true }) {
  const config = activeConfig();
  if (!config) throw new ProviderError('Choose an AI provider in Settings.', 400);
  const missing = missingField(config);
  if (missing) throw missingFieldError(config, missing);

  const hasImages = messages.some(({ images }) => images?.length > 0);
  if (hasImages && getProvider(config.id).images === 'ask') await requireImageSupport(config);
  try {
    return await adapterFor(config).generate({ config, system, messages, json });
  } catch (err) {
    throw hasImages ? explainImageRefusal(err) : err;
  }
}

// Whether images need the number check of services/imageCheck.js.
function needsImageCheck() {
  return getProvider(activeConfig()?.id)?.images === 'check';
}

// `overrides` are unsaved values from the Settings form.
async function listModels(id, overrides) {
  const config = resolveConfig(id, overrides);
  const missing = missingField(config);
  if (missing && missing !== 'model') throw missingFieldError(config, missing);
  return adapterFor(config).listModels({ config });
}

module.exports = { generateText, needsImageCheck, listModels, missingFieldError };
