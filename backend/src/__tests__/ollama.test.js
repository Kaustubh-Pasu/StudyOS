// Keeps undici's real Agent; only the network call is replaced.
jest.mock('undici', () => ({ ...jest.requireActual('undici') }));
const undici = require('undici');

const { generate, listModels, readsImages, contextSize } = require('../services/providers/ollama');

const config = {
  id: 'ollama',
  label: 'Local (Ollama)',
  apiKey: '',
  baseUrl: 'http://localhost:11434',
  model: 'local-model',
};
const messages = [{ role: 'user', content: 'Hello' }];

const realFetch = undici.fetch;
let showResponse;
let chatLines;

beforeEach(() => {
  showResponse = { model_info: { 'llama.context_length': 131072 } };
  chatLines = [{ message: { content: 'ok' }, done: true, done_reason: 'stop' }];
  undici.fetch = jest.fn(async (url) => {
    if (url.endsWith('/api/show')) return new Response(JSON.stringify(showResponse));
    return new Response(chatLines.map((l) => JSON.stringify(l) + '\n').join(''));
  });
});
afterAll(() => {
  undici.fetch = realFetch;
});

const run = (overrides = {}) => generate({ config, system: '', messages, json: true, ...overrides });

function chatBody() {
  const call = undici.fetch.mock.calls.find(([url]) => url.endsWith('/api/chat'));
  return JSON.parse(call[1].body);
}

describe('contextSize', () => {
  it('leaves room for the answer, within the limits', () => {
    expect(contextSize('a'.repeat(30))).toBe(12288);
    expect(contextSize('a'.repeat(30), 4096)).toBe(4096);
    expect(contextSize('a'.repeat(75000))).toBe(32768);
  });

  it('counts bytes, so non-English text is not underestimated', () => {
    expect(contextSize('語'.repeat(9000))).toBeGreaterThan(contextSize('a'.repeat(9000)));
  });

  it('leaves room for images, with a minimum for a small one', () => {
    const photo = { width: 2000, height: 1500 }; // 72 x 54 = 3,888 tokens
    expect(contextSize('a', undefined, [photo])).toBe(12288); // 3,888 + 8,192 for the answer
    expect(contextSize('a', undefined, [photo, photo, photo])).toBe(20480);
    const small = { width: 28, height: 28 };
    expect(contextSize('a'.repeat(12000), undefined, [small])).toBe(16384); // 4,000 + 1,024
    expect(contextSize('a'.repeat(12000))).toBe(12288);
  });

  it('refuses photos that do not fit', () => {
    const photo = { width: 2000, height: 1500 };
    expect(() => contextSize('a', undefined, Array(8).fill(photo))).toThrow(/photos don't fit/);
  });

  it('refuses text that would be cut off', () => {
    expect(() => contextSize('a'.repeat(100000))).toThrow(/too long/);
    expect(() => contextSize('a'.repeat(9000), 4096)).toThrow(/too long/);
  });
});

describe('generate', () => {
  it('sends the conversation with JSON mode and an explicit context size', async () => {
    await run({
      system: 'Be brief',
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'model', content: 'Hello' },
        { role: 'user', content: 'Bye' },
      ],
    });
    expect(chatBody()).toEqual({
      model: 'local-model',
      stream: true,
      format: 'json',
      options: { num_ctx: 12288 },
      messages: [
        { role: 'system', content: 'Be brief' },
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
        { role: 'user', content: 'Bye' },
      ],
    });
  });

  it('sends images beside the text of their message, in order', async () => {
    const png = (data) => ({ mimeType: 'image/png', width: 10, height: 10, data });
    await run({
      system: 'Be brief',
      messages: [{ role: 'user', content: 'Read', images: [png('AAA'), png('BBB')] }],
    });
    expect(chatBody().messages).toEqual([
      { role: 'system', content: 'Be brief' },
      { role: 'user', content: 'Read', images: ['AAA', 'BBB'] },
    ]);
  });

  it("respects the model's own context limit", async () => {
    showResponse = { model_info: { 'gemma.context_length': 8192 } };
    await run();
    expect(chatBody().options.num_ctx).toBe(8192);
  });

  it('refuses a long system prompt and conversation before calling the model', async () => {
    showResponse = { model_info: { 'gemma.context_length': 4096 } };
    const long = 'a'.repeat(4000);
    await expect(
      run({ system: long, messages: [{ role: 'user', content: long }] })
    ).rejects.toMatchObject({
      status: 400,
      message: 'This text is too long for the local model. Try a shorter text or another provider.',
    });
    expect(undici.fetch).toHaveBeenCalledTimes(1);
  });

  it('works when the model does not report a limit', async () => {
    showResponse = {};
    await run();
    expect(chatBody().options.num_ctx).toBe(12288);
  });

  it('joins the answer and ignores thinking', async () => {
    chatLines = [
      { message: { content: '', thinking: 'hmm' } },
      { message: { content: '{"a"' } },
      { message: { content: ':1}' } },
      { message: { content: '' }, done: true, done_reason: 'stop' },
    ];
    expect(await run()).toBe('{"a":1}');
  });

  it('rejects a cut-off answer', async () => {
    chatLines = [{ message: { content: '{' }, done: true, done_reason: 'length' }];
    await expect(run()).rejects.toThrow(/answer was cut off/);
  });

  it('reports an error sent mid-stream', async () => {
    chatLines = [{ error: 'out of memory' }];
    await expect(run()).rejects.toThrow('Local (Ollama) returned an error: out of memory');
  });

  it('explains a missing model', async () => {
    undici.fetch = jest.fn(async () => new Response('{"error":"not found"}', { status: 404 }));
    await expect(run()).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('couldn\'t find the model "local-model"'),
    });
  });
});

describe('readsImages', () => {
  it.each([
    [{ capabilities: ['completion', 'vision'] }, true],
    [{ capabilities: ['completion'] }, false],
    [{}, undefined],
  ])('reads %j as %s', async (answer, expected) => {
    showResponse = answer;
    expect(await readsImages({ config })).toBe(expected);
  });
});

describe('listModels', () => {
  it('returns sorted installed models', async () => {
    undici.fetch = jest.fn(
      async () => new Response(JSON.stringify({ models: [{ name: 'b:8b' }, { name: 'a:1b' }] }))
    );
    expect(await listModels({ config })).toEqual(['a:1b', 'b:8b']);
    expect(undici.fetch.mock.calls[0][0]).toBe('http://localhost:11434/api/tags');
  });
});
