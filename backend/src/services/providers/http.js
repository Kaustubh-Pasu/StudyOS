const undici = require('undici');
const { ProviderError } = require('./errors');

// Node's built-in fetch gives up after 5 minutes without a reply. A local model
// can need longer than that just to load and read a long syllabus.
const ANSWER_TIMEOUT_MS = 30 * 60 * 1000;
const dispatcher = new undici.Agent({
  headersTimeout: ANSWER_TIMEOUT_MS,
  bodyTimeout: ANSWER_TIMEOUT_MS,
});

const MAX_DETAIL_LENGTH = 200;

function unreachable(config) {
  return new ProviderError(`Can't reach ${config.label} at ${config.baseUrl}. Is it running?`);
}

function tooSlow(config) {
  return new ProviderError(
    `${config.label} took too long to answer. Try a shorter text or a smaller model.`
  );
}

function connectionError(config, err) {
  const timedOut = /^UND_ERR_(HEADERS|BODY)_TIMEOUT$/.test(err.cause?.code);
  return timedOut ? tooSlow(config) : unreachable(config);
}

function offline(config) {
  return new ProviderError(`Can't reach ${config.label}. Check your internet connection.`);
}

function declined(config) {
  return new ProviderError(`${config.label}'s model declined this request. Try another model.`);
}

function cutOff(config) {
  return new ProviderError(
    `${config.label}'s answer was cut off. Try a shorter text or another model.`
  );
}

// Provider messages sometimes echo the key back, so it is removed first.
function safeDetail(config, detail) {
  if (typeof detail !== 'string') return '';
  const redacted = config.apiKey ? detail.replaceAll(config.apiKey, '[key]') : detail;
  return redacted.trim().slice(0, MAX_DETAIL_LENGTH);
}

// `status` is undefined for errors reported after a response started.
function providerHttpError(config, status, detail) {
  const { label, model } = config;
  // Gemini reports a bad key as a plain 400.
  if (status === 401 || status === 403 || /^API key not valid/.test(detail)) {
    return new ProviderError(`${label} rejected the API key. Check it in Settings.`, 400);
  }
  if (status === 404 && !model) {
    return new ProviderError(
      `${label} has no API at ${config.baseUrl}. Check the server URL in Settings.`,
      400
    );
  }
  if (status === 404) {
    return new ProviderError(
      `${label} couldn't find the model "${model}". Check the model and server URL in Settings.`,
      400
    );
  }
  const reason = status >= 500 ? '' : safeDetail(config, detail);
  if (status === 429) {
    const advice = reason ? `: ${reason}` : '. Try again shortly.';
    return new ProviderError(`${label}'s rate limit or quota was reached${advice}`, 429);
  }
  const code = status ? ` (${status})` : '';
  const message = `${label} returned an error${code}${reason ? `: ${reason}` : '.'}`;
  return new ProviderError(message, undefined, status);
}

// Most providers send { error: { message } }, but Ollama sends { error }, and
// Mistral and some OpenAI-compatible servers send { message } or { detail }.
function errorDetail(body) {
  const candidates = [body?.error?.message, body?.error, body?.message, body?.detail];
  return candidates.find((value) => typeof value === 'string');
}

async function request(config, path, { method = 'GET', headers = {}, body } = {}) {
  let response;
  try {
    response = await undici.fetch(config.baseUrl + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json', ...headers } : headers,
      body: body ? JSON.stringify(body) : undefined,
      dispatcher,
      redirect: 'error', // never pass the key or the user's text on to another server
    });
  } catch (err) {
    throw connectionError(config, err);
  }
  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    throw providerHttpError(config, response.status, errorDetail(errorBody));
  }
  return response;
}

// Yields complete lines, however the network happened to split the bytes.
async function* readLines(config, response) {
  const decoder = new TextDecoder();
  let buffered = '';
  try {
    for await (const chunk of response.body) {
      buffered += decoder.decode(chunk, { stream: true });
      const lines = buffered.split('\n');
      buffered = lines.pop();
      for (const line of lines) yield line.trim();
    }
  } catch (err) {
    throw connectionError(config, err);
  }
  buffered += decoder.decode();
  if (buffered.trim()) yield buffered.trim();
}

function notAnAnswer(config, expected) {
  return new ProviderError(
    `${config.label} didn't return ${expected}. Check the server URL in Settings.`
  );
}

// Parses one JSON message out of a streamed chat answer.
function parseChatEvent(config, json) {
  let event;
  try {
    event = JSON.parse(json);
  } catch {
    throw notAnAnswer(config, 'a chat answer');
  }
  if (event.error) throw providerHttpError(config, undefined, errorDetail(event));
  return event;
}

// `pickNames` turns the provider's response body into an array of model names.
async function requestModelList(config, path, headers, pickNames) {
  // Without a model, a 404 is reported as a wrong URL rather than a wrong model.
  const response = await request({ ...config, model: '' }, path, { headers });
  try {
    return pickNames(await response.json());
  } catch {
    throw notAnAnswer(config, 'a model list');
  }
}

module.exports = {
  request,
  readLines,
  parseChatEvent,
  requestModelList,
  providerHttpError,
  notAnAnswer,
  offline,
  declined,
  cutOff,
};
