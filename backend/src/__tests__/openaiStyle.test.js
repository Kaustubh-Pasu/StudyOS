const { generate, listModels } = require('../services/providers/openaiStyle');

const openai = {
  id: 'openai',
  label: 'OpenAI',
  apiKey: 'secret-key',
  baseUrl: 'https://api.openai.com/v1',
  model: 'some-model',
};
const lmstudio = {
  id: 'lmstudio',
  label: 'LM Studio',
  apiKey: '',
  baseUrl: 'http://localhost:1234/v1',
  model: 'local-model',
};
const messages = [{ role: 'user', content: 'Hello' }];

const realFetch = global.fetch;
beforeEach(() => {
  global.fetch = jest.fn();
});
afterAll(() => {
  global.fetch = realFetch;
});

// Builds a streamed Response from raw byte chunks.
function streamResponse(chunks) {
  const body = new ReadableStream({
    start(controller) {
      chunks.forEach((c) => controller.enqueue(typeof c === 'string' ? Buffer.from(c) : c));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

function event(delta, finishReason = null) {
  return `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] })}\n\n`;
}

function errorResponse(status, body) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

function sentBody() {
  return JSON.parse(global.fetch.mock.calls[0][1].body);
}

describe('generate request', () => {
  beforeEach(() => {
    global.fetch.mockResolvedValue(streamResponse([event({ content: 'ok' }), 'data: [DONE]\n\n']));
  });

  it('streams a chat completion with the system prompt first and roles translated', async () => {
    await generate({
      config: openai,
      system: 'Be brief',
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'model', content: 'Hello' },
        { role: 'user', content: 'Bye' },
      ],
      json: true,
    });

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(options.method).toBe('POST');
    expect(options.redirect).toBe('error'); // the key and text go to this server only
    expect(options.headers.Authorization).toBe('Bearer secret-key');
    expect(sentBody()).toEqual({
      model: 'some-model',
      stream: true,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Be brief' },
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
        { role: 'user', content: 'Bye' },
      ],
    });
  });

  it('omits JSON mode, the auth header and the system message when they do not apply', async () => {
    await generate({ config: lmstudio, system: '', messages, json: true });
    expect(sentBody()).not.toHaveProperty('response_format');
    expect(global.fetch.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
    expect(sentBody().messages).toEqual([{ role: 'user', content: 'Hello' }]);
  });
});

describe('generate response', () => {
  const run = () => generate({ config: openai, system: '', messages, json: true });

  it('joins text split inside a line and inside a multi-byte character', async () => {
    const bytes = Buffer.from(event({ content: '{"a":"' }) + event({ content: 'é"}' }, 'stop'));
    const split = bytes.indexOf(Buffer.from('é')) + 1;
    global.fetch.mockResolvedValue(
      streamResponse([bytes.subarray(0, 9), bytes.subarray(9, split), bytes.subarray(split)])
    );
    expect(await run()).toBe('{"a":"é"}');
  });

  it('ignores reasoning text, comments, usage-only events and [DONE]', async () => {
    global.fetch.mockResolvedValue(
      streamResponse([
        ': keep-alive\r\n\r\n',
        event({ reasoning_content: 'hmm' }),
        event({ content: 'yes' }),
        'data: {"choices":[],"usage":{}}\n\n',
        'data: [DONE]\n\n',
      ])
    );
    expect(await run()).toBe('yes');
  });

  it('reads a final event that has no trailing newline', async () => {
    global.fetch.mockResolvedValue(streamResponse([event({ content: 'end' }).trimEnd()]));
    expect(await run()).toBe('end');
  });

  it('keeps only the text parts when content is a list', async () => {
    const content = [{ type: 'thinking', thinking: [] }, { type: 'text', text: 'yes' }];
    global.fetch.mockResolvedValue(streamResponse([event({ content })]));
    expect(await run()).toBe('yes');
  });

  it.each([['a web page', '<html></html>'], ['a broken event', 'data: {oops\n\n']])(
    'points at the server URL when the answer is %s',
    async (_label, text) => {
      global.fetch.mockResolvedValue(streamResponse([text]));
      await expect(run()).rejects.toMatchObject({
        status: 502,
        message: "OpenAI didn't return a chat answer. Check the server URL in Settings.",
      });
    }
  );

  it('rejects an answer cut off by the output limit', async () => {
    global.fetch.mockResolvedValue(streamResponse([event({ content: '{"a"' }, 'length')]));
    await expect(run()).rejects.toMatchObject({
      status: 502,
      message: "OpenAI's answer was cut off. Try a shorter text or another model.",
    });
  });

  it('reports an error sent inside a successful stream', async () => {
    global.fetch.mockResolvedValue(streamResponse(['data: {"error":{"message":"boom"}}\n\n']));
    await expect(run()).rejects.toMatchObject({ status: 502, message: expect.stringContaining('boom') });
  });

  it('reports a connection dropped mid-stream', async () => {
    const body = new ReadableStream({
      pull(controller) {
        controller.error(new TypeError('terminated'));
      },
    });
    global.fetch.mockResolvedValue(new Response(body, { status: 200 }));
    await expect(run()).rejects.toMatchObject({ status: 502, message: /Can't reach OpenAI/ });
  });
});

describe('errors', () => {
  const run = (config = openai) => generate({ config, system: '', messages, json: true });

  it.each([
    [401, 400, 'OpenAI rejected the API key. Check it in Settings.'],
    [403, 400, 'OpenAI rejected the API key. Check it in Settings.'],
    [
      404,
      400,
      'OpenAI couldn\'t find the model "some-model". Check the model and server URL in Settings.',
    ],
    [429, 429, "OpenAI's rate limit was reached. Try again shortly."],
    [500, 502, 'OpenAI returned an error (500).'],
  ])('maps HTTP %i to %i', async (status, expectedStatus, message) => {
    global.fetch.mockResolvedValue(errorResponse(status, { error: { message: 'secret-key bad' } }));
    await expect(run()).rejects.toMatchObject({ status: expectedStatus, message });
  });

  it('passes on the reason for other 4xx errors without the API key', async () => {
    const reason = 'secret-key sent too much ' + 'x'.repeat(500);
    global.fetch.mockResolvedValue(errorResponse(400, { error: { message: reason } }));
    const err = await run().catch((e) => e);
    expect(err.status).toBe(502);
    expect(err.message).toMatch(/^OpenAI returned an error \(400\): \[key\] sent too much x/);
    expect(err.message).not.toContain('secret-key');
    expect(err.message.length).toBeLessThan(250);
  });

  it('accepts string errors and unreadable error bodies', async () => {
    global.fetch.mockResolvedValueOnce(errorResponse(400, { error: 'context too long' }));
    await expect(run(lmstudio)).rejects.toThrow('LM Studio returned an error (400): context too long');
    global.fetch.mockResolvedValueOnce(errorResponse(400, '<html>'));
    await expect(run(lmstudio)).rejects.toThrow('LM Studio returned an error (400).');
  });

  it('explains an unreachable server', async () => {
    global.fetch.mockRejectedValue(new TypeError('fetch failed'));
    await expect(run(lmstudio)).rejects.toMatchObject({
      status: 502,
      message: "Can't reach LM Studio at http://localhost:1234/v1. Is it running?",
    });
  });
});

describe('listModels', () => {
  it('returns sorted model ids', async () => {
    global.fetch.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }] }), { status: 200 })
    );
    expect(await listModels({ config: lmstudio })).toEqual(['a', 'b']);
    expect(global.fetch.mock.calls[0][0]).toBe('http://localhost:1234/v1/models');
  });

  it('blames the server URL, not the model, when the list is not found', async () => {
    global.fetch.mockResolvedValue(errorResponse(404, {}));
    await expect(listModels({ config: lmstudio })).rejects.toMatchObject({
      status: 400,
      message: 'LM Studio has no API at http://localhost:1234/v1. Check the server URL in Settings.',
    });
  });

  it('explains an answer that is not a model list', async () => {
    global.fetch.mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(listModels({ config: lmstudio })).rejects.toThrow(
      "LM Studio didn't return a model list. Check the server URL in Settings."
    );
  });
});
