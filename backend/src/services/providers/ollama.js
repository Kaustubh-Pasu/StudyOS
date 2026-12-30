// Adapter for Ollama's native API. Its OpenAI-style API can't set the context
// size, so a long syllabus would be cut off without any warning.
const { ProviderError } = require('./errors');
const { request, readLines, parseChatEvent, requestModelList, cutOff } = require('./http');
const { toAssistantRoles } = require('./messages');

const MAX_CONTEXT = 32768; // larger contexts need more memory than most laptops have
const CONTEXT_STEP = 4096; // rounding avoids reloading the model for every small change
const ANSWER_TOKENS = 8192;
const MIN_ANSWER_TOKENS = 2048;
const BYTES_PER_TOKEN = 3; // deliberately low: overestimating tokens is the safe side
const PIXELS_PER_TOKEN = 28; // along each side of an image
const MIN_IMAGE_TOKENS = 1024; // Ollama gives some models at least this many

const TOO_LONG = 'This text is too long for the local model. Try a shorter text or another provider.';
const TOO_MANY_IMAGES =
  "These photos don't fit in the local model at once. Add fewer at a time, or use another provider.";

function imageTokens({ width, height }) {
  const tokens = Math.ceil(width / PIXELS_PER_TOKEN) * Math.ceil(height / PIXELS_PER_TOKEN);
  return Math.max(tokens, MIN_IMAGE_TOKENS);
}

function contextSize(text, modelLimit, images = []) {
  const textTokens = Math.ceil(Buffer.byteLength(text) / BYTES_PER_TOKEN);
  const promptTokens = images.reduce((sum, image) => sum + imageTokens(image), textTokens);
  const limit = Math.min(MAX_CONTEXT, modelLimit || MAX_CONTEXT);
  if (promptTokens + MIN_ANSWER_TOKENS > limit) {
    throw new ProviderError(images.length > 0 ? TOO_MANY_IMAGES : TOO_LONG, 400);
  }
  const needed = Math.ceil((promptTokens + ANSWER_TOKENS) / CONTEXT_STEP) * CONTEXT_STEP;
  return Math.min(needed, limit);
}

async function describeModel(config) {
  const response = await request(config, '/api/show', {
    method: 'POST',
    body: { model: config.model },
  });
  return response.json().catch(() => ({}));
}

// The field name starts with the model family, e.g. "llama.context_length".
async function modelContextLimit(config) {
  const { model_info: info = {} } = await describeModel(config);
  const field = Object.keys(info).find((name) => name.endsWith('.context_length'));
  return info[field];
}

// Ollama takes a message's images in a list beside its text.
function toOllamaMessages(system, messages) {
  const chat = toAssistantRoles(messages, (text) => text).map((message, i) => {
    const { images } = messages[i];
    return images?.length ? { ...message, images: images.map(({ data }) => data) } : message;
  });
  return system ? [{ role: 'system', content: system }, ...chat] : chat;
}

async function generate({ config, system, messages, json }) {
  const chat = toOllamaMessages(system, messages);
  const promptText = chat.map((m) => m.content).join('\n');
  const images = messages.flatMap((m) => m.images ?? []);
  const numCtx = contextSize(promptText, await modelContextLimit(config), images);

  const response = await request(config, '/api/chat', {
    method: 'POST',
    body: {
      model: config.model,
      messages: chat,
      stream: true,
      ...(json && { format: 'json' }),
      options: { num_ctx: numCtx },
    },
  });

  let text = '';
  for await (const line of readLines(config, response)) {
    if (!line) continue;
    const event = parseChatEvent(config, line);
    if (event.done_reason === 'length') throw cutOff(config);
    text += event.message?.content || '';
  }
  return text;
}

async function listModels({ config }) {
  return requestModelList(config, '/api/tags', {}, (body) => body.models.map((m) => m.name).sort());
}

// Whether the model reads images. Undefined from an old Ollama, which doesn't say.
async function readsImages({ config }) {
  return (await describeModel(config)).capabilities?.includes('vision');
}

module.exports = { generate, listModels, readsImages, contextSize };
