// Adapter for every server that speaks the OpenAI chat completions format:
// OpenAI, Mistral, LM Studio and custom OpenAI-compatible servers.
const { getProvider } = require('./catalog');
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

function toChatMessages(system, messages) {
  const chat = messages.map(({ role, content }) => ({
    role: role === 'model' ? 'assistant' : role,
    content,
  }));
  return system ? [{ role: 'system', content: system }, ...chat] : chat;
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
    messages: toChatMessages(system, messages),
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

module.exports = { generate, listModels };
