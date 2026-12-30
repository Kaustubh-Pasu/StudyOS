// Adapter for Google Gemini. The only file that imports the SDK.
const {
  GoogleGenerativeAI,
  GoogleGenerativeAIError,
  GoogleGenerativeAIFetchError,
  GoogleGenerativeAIResponseError,
} = require('@google/generative-ai');
const { requestModelList, providerHttpError, offline, declined, cutOff } = require('./http');

// The SDK wraps the API's reason as "…: [400 Bad Request] <reason> [<details>]".
function reasonFrom(message) {
  return message.replace(/^.*?\[\d{3}[^\]]*\]\s*/s, '').replace(/\s*\[\{.*$/s, '');
}

function toProviderError(config, err) {
  if (err instanceof GoogleGenerativeAIFetchError) {
    return providerHttpError(config, err.status, reasonFrom(err.message));
  }
  if (err instanceof GoogleGenerativeAIResponseError) return declined(config);
  if (err instanceof GoogleGenerativeAIError) return offline(config);
  return err;
}

function toParts({ content, images = [] }) {
  const photos = images.map(({ mimeType, data }) => ({ inlineData: { mimeType, data } }));
  return [...photos, { text: content }];
}

async function generate({ config, system, messages }) {
  const model = new GoogleGenerativeAI(config.apiKey).getGenerativeModel({
    model: config.model,
    ...(system && { systemInstruction: system }),
  });
  const history = messages
    .slice(0, -1)
    .map((message) => ({ role: message.role, parts: toParts(message) }));
  const lastMessage = toParts(messages[messages.length - 1]);

  try {
    const { response } = await model.startChat({ history }).sendMessage(lastMessage);
    if (response.candidates?.[0]?.finishReason === 'MAX_TOKENS') throw cutOff(config);
    return response.text();
  } catch (err) {
    throw toProviderError(config, err);
  }
}

async function listModels({ config }) {
  const headers = { 'x-goog-api-key': config.apiKey };
  return requestModelList(config, '/models?pageSize=1000', headers, (body) =>
    body.models
      .filter((m) => m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .sort()
  );
}

module.exports = { generate, listModels };
