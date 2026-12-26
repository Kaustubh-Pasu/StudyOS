// Adapter for Anthropic's Claude models. The only file that imports the SDK.
const Anthropic = require('@anthropic-ai/sdk');
const { providerHttpError, offline, declined, cutOff } = require('./http');
const { toAssistantRoles } = require('./messages');

const MAX_OUTPUT_TOKENS = 32000;

// The SDK reads ANTHROPIC_AUTH_TOKEN and ANTHROPIC_BASE_URL by default. Both are
// set explicitly so the saved key only goes to Anthropic.
function createClient({ apiKey, baseUrl }) {
  return new Anthropic({ apiKey, authToken: null, baseURL: baseUrl });
}

function withImages(text, images) {
  const photos = images.map(({ mimeType, data }) => ({
    type: 'image',
    source: { type: 'base64', media_type: mimeType, data },
  }));
  return [...photos, { type: 'text', text }];
}

function toProviderError(config, err) {
  if (err instanceof Anthropic.APIConnectionError) return offline(config);
  if (err instanceof Anthropic.APIError) {
    return providerHttpError(config, err.status, err.apiMessage);
  }
  return err;
}

// No sampling or thinking options: which ones are allowed depends on the model.
async function requestMessage(config, system, messages) {
  try {
    const stream = createClient(config).messages.stream({
      model: config.model,
      max_tokens: MAX_OUTPUT_TOKENS,
      ...(system && { system }),
      messages: toAssistantRoles(messages, withImages),
    });
    return await stream.finalMessage();
  } catch (err) {
    throw toProviderError(config, err);
  }
}

async function generate({ config, system, messages }) {
  const message = await requestMessage(config, system, messages);
  if (message.stop_reason === 'refusal') throw declined(config);
  if (message.stop_reason === 'max_tokens') throw cutOff(config);
  return message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
}

async function listModels({ config }) {
  const ids = [];
  try {
    for await (const model of createClient(config).models.list()) ids.push(model.id);
  } catch (err) {
    throw toProviderError(config, err);
  }
  return ids;
}

// Whether the model reads images, or undefined when the API doesn't say.
async function readsImages({ config }) {
  try {
    const model = await createClient(config).models.retrieve(config.model);
    return model.capabilities?.image_input?.supported;
  } catch (err) {
    throw toProviderError(config, err);
  }
}

module.exports = { generate, listModels, readsImages };
