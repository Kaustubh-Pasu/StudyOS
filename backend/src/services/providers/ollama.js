// Adapter for Ollama's native API. Its OpenAI-style API can't set the context
// size, so a long syllabus would be cut off without any warning.
const { ProviderError } = require('./errors');
const { request, readLines, parseChatEvent, requestModelList, cutOff } = require('./http');
const { toChatMessages } = require('./messages');

const MAX_CONTEXT = 32768; // larger contexts need more memory than most laptops have
const CONTEXT_STEP = 4096; // rounding avoids reloading the model for every small change
const ANSWER_TOKENS = 8192;
const MIN_ANSWER_TOKENS = 2048;
const BYTES_PER_TOKEN = 3; // deliberately low: overestimating tokens is the safe side

function contextSize(text, modelLimit) {
  const promptTokens = Math.ceil(Buffer.byteLength(text) / BYTES_PER_TOKEN);
  const limit = Math.min(MAX_CONTEXT, modelLimit || MAX_CONTEXT);
  if (promptTokens + MIN_ANSWER_TOKENS > limit) {
    throw new ProviderError(
      'This text is too long for the local model. Try a shorter text or another provider.',
      400
    );
  }
  const needed = Math.ceil((promptTokens + ANSWER_TOKENS) / CONTEXT_STEP) * CONTEXT_STEP;
  return Math.min(needed, limit);
}

// The field name starts with the model family, e.g. "llama.context_length".
async function modelContextLimit(config) {
  const response = await request(config, '/api/show', {
    method: 'POST',
    body: { model: config.model },
  });
  const { model_info: info = {} } = await response.json().catch(() => ({}));
  const field = Object.keys(info).find((name) => name.endsWith('.context_length'));
  return info[field];
}

async function generate({ config, system, messages, json }) {
  const chat = toChatMessages(system, messages);
  const promptText = chat.map((m) => m.content).join('\n');
  const numCtx = contextSize(promptText, await modelContextLimit(config));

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

module.exports = { generate, listModels, contextSize };
