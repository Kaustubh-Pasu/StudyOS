const mockStream = jest.fn();
const mockList = jest.fn();

// Replaces the client but keeps the SDK's real error classes.
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  const Client = jest.fn(() => ({
    messages: { stream: mockStream },
    models: { list: mockList },
  }));
  return Object.assign(Client, {
    APIError: actual.APIError,
    APIConnectionError: actual.APIConnectionError,
  });
});

const Anthropic = require('@anthropic-ai/sdk');
const { generate, listModels } = require('../services/providers/anthropic');

const config = {
  id: 'anthropic',
  label: 'Anthropic',
  apiKey: 'secret-key',
  baseUrl: 'https://api.anthropic.com',
  model: 'some-model',
};
const messages = [{ role: 'user', content: 'Hello' }];
const run = (overrides = {}) =>
  generate({ config, system: 'Be brief', messages, json: true, ...overrides });

function respondWith(message) {
  mockStream.mockReturnValue({
    finalMessage: async () => ({ stop_reason: 'end_turn', content: [], ...message }),
  });
}

function failWith(error) {
  mockStream.mockReturnValue({ finalMessage: () => Promise.reject(error) });
}

function apiError(status, message) {
  const body = { type: 'error', error: { type: 'some_error', message } };
  return new Anthropic.APIError(status, body, message, new Headers());
}

beforeEach(() => {
  jest.clearAllMocks();
  respondWith({ content: [{ type: 'text', text: 'ok' }] });
});

describe('generate', () => {
  it('sends only options every Claude model accepts', async () => {
    await run({ messages: [...messages, { role: 'model', content: 'Hi' }, ...messages] });
    expect(mockStream).toHaveBeenCalledWith({
      model: 'some-model',
      max_tokens: 32000,
      system: 'Be brief',
      messages: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi' },
        { role: 'user', content: 'Hello' },
      ],
    });
  });

  it('omits an empty system prompt', async () => {
    await run({ system: '' });
    expect(mockStream.mock.calls[0][0]).not.toHaveProperty('system');
  });

  it("uses only the configured key and server, not the SDK's environment variables", async () => {
    await run();
    expect(Anthropic).toHaveBeenCalledWith({
      apiKey: 'secret-key',
      authToken: null,
      baseURL: 'https://api.anthropic.com',
    });
  });

  it('joins text blocks and ignores thinking', async () => {
    respondWith({
      content: [
        { type: 'thinking', thinking: 'hmm' },
        { type: 'text', text: '{"a"' },
        { type: 'text', text: ':1}' },
      ],
    });
    expect(await run()).toBe('{"a":1}');
  });

  it.each([
    ['refusal', "Anthropic's model declined this request. Try another model."],
    ['max_tokens', "Anthropic's answer was cut off. Try a shorter text or another model."],
  ])('explains stop reason %s', async (stopReason, message) => {
    respondWith({ stop_reason: stopReason });
    await expect(run()).rejects.toMatchObject({ status: 502, message });
  });
});

describe('errors', () => {
  it('explains a connection failure', async () => {
    failWith(new Anthropic.APIConnectionError({ message: 'nope' }));
    await expect(run()).rejects.toMatchObject({
      status: 502,
      message: "Can't reach Anthropic. Check your internet connection.",
    });
  });

  it.each([
    [401, 400, 'Anthropic rejected the API key. Check it in Settings.'],
    [429, 429, "Anthropic's rate limit or quota was reached: credit balance is too low"],
    [400, 502, 'Anthropic returned an error (400): credit balance is too low'],
    [529, 502, 'Anthropic returned an error (529).'],
  ])('maps HTTP %i to %i', async (status, expected, message) => {
    failWith(apiError(status, 'credit balance is too low'));
    await expect(run()).rejects.toMatchObject({ status: expected, message });
  });

  it('reports an error sent mid-stream, which has no HTTP status', async () => {
    failWith(apiError(undefined, 'Overloaded'));
    await expect(run()).rejects.toMatchObject({
      status: 502,
      message: 'Anthropic returned an error: Overloaded',
    });
  });

  it('does not disguise bugs as provider errors', async () => {
    failWith(new TypeError('bug'));
    await expect(run()).rejects.toThrow(TypeError);
  });
});

describe('listModels', () => {
  it('returns every model id in the order given, newest first', async () => {
    mockList.mockReturnValue(
      (async function* () {
        yield { id: 'z-new' };
        yield { id: 'a-old' };
      })()
    );
    expect(await listModels({ config })).toEqual(['z-new', 'a-old']);
  });

  it('explains a rejected key', async () => {
    mockList.mockImplementation(() => {
      throw apiError(401, 'invalid x-api-key');
    });
    await expect(listModels({ config })).rejects.toThrow(/rejected the API key/);
  });
});
