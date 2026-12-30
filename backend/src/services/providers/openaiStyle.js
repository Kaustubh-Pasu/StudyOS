// Adapter for every server that speaks the OpenAI chat completions format:
// OpenAI, Mistral, LM Studio and custom OpenAI-compatible servers.
const { getProvider } = require('./catalog');
const { toChatMessages } = require('./messages');
const {
  request,
  readLines,
  parseChatEvent,
  requestModelList,
  notAnAnswer,
  cutOff,
} = require('./http');

function authHeaders(config) {
  return config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {};
}

function withImages(text, images) {
  const photos = images.map(({ mimeType, data }) => ({
    type: 'image_url',
    image_url: { url: `data:${mimeType};base64,${data}` },
  }));
  return [{ type: 'text', text }, ...photos];
}

// Some Mistral models send a list of parts, with their reasoning kept separate.
function textOf(content) {
  if (!Array.isArray(content)) return content || '';
  return content.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

// Streams so a slow local model can't hit fetch's wait limit, but returns the
// complete text: callers need whole JSON documents.
async function generate({ config, system, messages, json }) {
  const body = {
    model: config.model,
    messages: toChatMessages(system, messages, withImages),
    stream: true,
  };
  if (json && getProvider(config.id).jsonMode) body.response_format = { type: 'json_object' };

  const response = await request(config, '/chat/completions', {
    method: 'POST',
    headers: authHeaders(config),
    body,
  });

  let text = '';
  let answered = false;
  for await (const line of readLines(config, response)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice('data:'.length).trim();
    if (data === '[DONE]') break;
    const choice = parseChatEvent(config, data).choices?.[0];
    if (choice?.finish_reason === 'length') throw cutOff(config);
    text += textOf(choice?.delta?.content);
    answered = true;
  }
  if (!answered) throw notAnAnswer(config, 'a chat answer');
  return text;
}

async function listModels({ config }) {
  return requestModelList(config, '/models', authHeaders(config), (body) =>
    body.data.map((m) => m.id).sort()
  );
}

// Whether the model reads images: true, false, or undefined when the server doesn't say.
// Only some of these servers can be asked; see `images` in catalog.js.
const IMAGE_LOOKUPS = {
  async mistral(config) {
    const path = `/models/${encodeURIComponent(config.model)}`;
    const response = await request(config, path, { headers: authHeaders(config) });
    return (await response.json()).capabilities?.vision;
  },

  // LM Studio's own API is beside the OpenAI-style one, and names a model in several ways.
  async lmstudio(config) {
    const server = { ...config, baseUrl: config.baseUrl.replace(/\/v1$/, '') };
    const response = await request(server, '/api/v1/models');
    const namesOf = ({ key, selected_variant: selected, variants = [], loaded_instances: loaded = [] }) =>
      [key, selected, ...variants, ...loaded.map(({ id }) => id)];
    const { models } = await response.json();
    return models.find((model) => namesOf(model).includes(config.model))?.capabilities?.vision;
  },
};

async function readsImages({ config }) {
  return IMAGE_LOOKUPS[config.id](config);
}

module.exports = { generate, listModels, readsImages };
