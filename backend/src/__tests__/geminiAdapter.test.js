// Keeps undici's real Agent; only the network call is replaced.
jest.mock('undici', () => ({ ...jest.requireActual('undici') }));
const undici = require('undici');

const mockSendMessage = jest.fn();
const mockStartChat = jest.fn(() => ({ sendMessage: mockSendMessage }));
const mockGetGenerativeModel = jest.fn(() => ({ startChat: mockStartChat }));

// Replaces the client but keeps the SDK's real error classes.
jest.mock('@google/generative-ai', () => ({
  ...jest.requireActual('@google/generative-ai'),
  GoogleGenerativeAI: jest.fn(() => ({ getGenerativeModel: mockGetGenerativeModel })),
}));

const {
  GoogleGenerativeAI,
  GoogleGenerativeAIError,
  GoogleGenerativeAIFetchError,
  GoogleGenerativeAIResponseError,
} = require('@google/generative-ai');
const { generate, listModels } = require('../services/providers/gemini');

const config = {
  id: 'gemini',
  label: 'Google Gemini',
  apiKey: 'secret-key',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  model: 'some-model',
};
const messages = [{ role: 'user', content: 'Hello' }];
const png = (data) => ({ mimeType: 'image/png', width: 10, height: 10, data });
const run = (overrides = {}) =>
  generate({ config, system: '', messages, json: true, ...overrides });

function respondWith(text, finishReason = 'STOP') {
  mockSendMessage.mockResolvedValue({
    response: { text: () => text, candidates: [{ finishReason }] },
  });
}

function fetchError(status, reason) {
  return new GoogleGenerativeAIFetchError(
    `Error fetching from https://x/models/y:generateContent: [${status} Some Status] ${reason}`,
    status
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  respondWith('ok');
});

describe('generate', () => {
  it('sends a single message with empty history and no system instruction', async () => {
    expect(await run()).toBe('ok');
    expect(GoogleGenerativeAI).toHaveBeenCalledWith('secret-key');
    expect(mockGetGenerativeModel).toHaveBeenCalledWith({ model: 'some-model' });
    expect(mockStartChat).toHaveBeenCalledWith({ history: [] });
    expect(mockSendMessage).toHaveBeenCalledWith([{ text: 'Hello' }]);
  });

  it('passes earlier messages as history and the system prompt as an instruction', async () => {
    await run({
      system: 'Be brief',
      messages: [...messages, { role: 'model', content: 'Hi' }, { role: 'user', content: 'Bye' }],
    });
    expect(mockGetGenerativeModel).toHaveBeenCalledWith({
      model: 'some-model',
      systemInstruction: 'Be brief',
    });
    expect(mockStartChat).toHaveBeenCalledWith({
      history: [
        { role: 'user', parts: [{ text: 'Hello' }] },
        { role: 'model', parts: [{ text: 'Hi' }] },
      ],
    });
    expect(mockSendMessage).toHaveBeenCalledWith([{ text: 'Bye' }]);
  });

  it('sends images in order, before the text', async () => {
    await run({
      messages: [{ role: 'user', content: 'Read', images: [png('AAA'), png('BBB')] }],
    });
    expect(mockSendMessage).toHaveBeenCalledWith([
      { inlineData: { mimeType: 'image/png', data: 'AAA' } },
      { inlineData: { mimeType: 'image/png', data: 'BBB' } },
      { text: 'Read' },
    ]);
  });

  it('rejects a cut-off answer', async () => {
    respondWith('{', 'MAX_TOKENS');
    await expect(run()).rejects.toThrow(/answer was cut off/);
  });

  it('explains a blocked answer', async () => {
    mockSendMessage.mockResolvedValue({
      response: {
        text: () => {
          throw new GoogleGenerativeAIResponseError('SAFETY');
        },
      },
    });
    await expect(run()).rejects.toMatchObject({
      status: 502,
      message: "Google Gemini's model declined this request. Try another model.",
    });
  });
});

describe('errors', () => {
  it.each([
    [429, 'Quota', 429, "Google Gemini's rate limit or quota was reached: Quota"],
    [
      400,
      'API key not valid. Please pass a valid API key. [{"reason":"x"}]',
      400,
      'Google Gemini rejected the API key. Check it in Settings.',
    ],
    [
      400,
      'Input too long. [{"reason":"x"}]',
      502,
      'Google Gemini returned an error (400): Input too long.',
    ],
  ])('maps HTTP %i "%s"', async (status, reason, expected, message) => {
    mockSendMessage.mockRejectedValue(fetchError(status, reason));
    await expect(run()).rejects.toMatchObject({ status: expected, message });
  });

  it('explains a connection failure', async () => {
    mockSendMessage.mockRejectedValue(
      new GoogleGenerativeAIError('Error fetching from https://x: fetch failed')
    );
    await expect(run()).rejects.toMatchObject({
      status: 502,
      message: "Can't reach Google Gemini. Check your internet connection.",
    });
  });
});

describe('listModels', () => {
  const realFetch = undici.fetch;
  afterEach(() => {
    undici.fetch = realFetch;
  });

  it('returns models that can generate text, without sending the key in the URL', async () => {
    const body = {
      models: [
        { name: 'models/b', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/embed', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/a', supportedGenerationMethods: ['generateContent'] },
      ],
    };
    undici.fetch = jest.fn(async () => new Response(JSON.stringify(body)));
    expect(await listModels({ config })).toEqual(['a', 'b']);
    const [url, options] = undici.fetch.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000');
    expect(options.headers).toEqual({ 'x-goog-api-key': 'secret-key' });
  });

  it('explains a rejected key', async () => {
    const body = { error: { message: 'API key not valid. Please pass a valid API key.' } };
    undici.fetch = jest.fn(async () => new Response(JSON.stringify(body), { status: 400 }));
    await expect(listModels({ config })).rejects.toMatchObject({
      status: 400,
      message: 'Google Gemini rejected the API key. Check it in Settings.',
    });
  });
});
