const os = require('os');
const fs = require('fs');
const path = require('path');

jest.mock('../services/providers/openaiStyle');

const request = require('./helpers/request');
const express = require('express');
const openaiStyle = require('../services/providers/openaiStyle');
const { ProviderError } = require('../services/providers/errors');
const settingsRouter = require('../routes/settings');

const app = express();
app.use(express.json());
app.use('/settings', settingsRouter);

const ORIGINAL_ENV = process.env;
let tmpDir;
let settingsPath;

beforeEach(() => {
  jest.clearAllMocks();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-settings-test-'));
  settingsPath = path.join(tmpDir, 'settings.json');
  process.env = { PATH: ORIGINAL_ENV.PATH, DATA_DIR: tmpDir };
});
afterEach(() => {
  process.env = ORIGINAL_ENV;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const get = () => request(app).get('/settings');
const put = (body) => request(app).put('/settings').send(body);
const listModels = (body) => request(app).post('/settings/models').send(body);
const onDisk = () => JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
const providerIn = (res, id) => res.body.providers.find((p) => p.id === id);

describe('GET /settings', () => {
  it('describes every provider on a fresh install', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ provider: null, ready: false });
    expect(res.body.providers).toHaveLength(7);
    expect(providerIn(res, 'ollama')).toEqual({
      id: 'ollama',
      label: 'Local (Ollama)',
      keyMode: 'none',
      hasKey: false,
      urlEditable: true,
      baseUrl: 'http://localhost:11434',
      model: '',
    });
  });

  it('counts a key from the environment', async () => {
    process.env.GEMINI_API_KEY = 'env-key';
    const res = await get();
    expect(res.body.ready).toBe(true);
    expect(providerIn(res, 'gemini').hasKey).toBe(true);
  });

  it('never returns a key', async () => {
    process.env.MISTRAL_API_KEY = 'env-secret';
    const saved = await put({ provider: 'gemini', apiKey: 'sk-super-secret' });
    const res = await get();
    expect(providerIn(res, 'gemini').hasKey).toBe(true);
    for (const { body } of [saved, res]) {
      expect(JSON.stringify(body)).not.toMatch(/super-secret|env-secret/);
    }
  });
});

describe('PUT /settings', () => {
  it('saves a provider, makes it active and returns the new settings', async () => {
    const res = await put({ provider: 'ollama', model: 'local-model' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ provider: 'ollama', ready: true });
    expect(res.body).toEqual((await get()).body);
  });

  it("keeps each provider's own values when switching", async () => {
    await put({ provider: 'gemini', apiKey: 'g-key', model: 'g-model' });
    await put({ provider: 'openai', apiKey: 'o-key', model: 'o-model' });
    const res = await put({ provider: 'gemini', apiKey: '' });
    expect(res.status).toBe(200);
    expect(providerIn(res, 'gemini')).toMatchObject({ hasKey: true, model: 'g-model' });
    expect(onDisk().providers.openai).toEqual({ apiKey: 'o-key', model: 'o-model' });
  });

  it.each([
    ['an unknown provider', { provider: 'nope' }, /provider/i],
    ['a missing provider', {}, /provider/i],
    ['a missing key', { provider: 'openai', model: 'm' }, /API key/],
    ['a whitespace key', { provider: 'openai', apiKey: '  ', model: 'm' }, /API key/],
    ['a missing model', { provider: 'openai', apiKey: 'k' }, /model/],
    ['a missing URL', { provider: 'openai-compatible', model: 'm' }, /server URL/],
    ['an invalid URL', { provider: 'ollama', baseUrl: 'localhost', model: 'm' }, /Server URL/],
    ['a non-string field', { provider: 'ollama', model: 5 }, /model/],
  ])('rejects %s and changes nothing', async (_label, body, message) => {
    await put({ provider: 'gemini', apiKey: 'g-key' });
    const before = onDisk();
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
    expect(onDisk()).toEqual(before);
  });

  it('forgets the saved key when the server changes', async () => {
    const provider = 'openai-compatible';
    await put({ provider, baseUrl: 'https://a.test/v1/', apiKey: 'a-key', model: 'm' });
    expect(onDisk().providers[provider].baseUrl).toBe('https://a.test/v1');
    await put({ provider, baseUrl: 'https://a.test/v2', model: 'm' });
    expect(onDisk().providers[provider].apiKey).toBe('a-key');
    const res = await put({ provider, baseUrl: 'https://b.test/v1', model: 'm' });
    expect(providerIn(res, provider).hasKey).toBe(false);
    expect(fs.readFileSync(settingsPath, 'utf8')).not.toContain('a-key');
  });

  it('keeps a saved key tied to its server when the environment URL changes later', async () => {
    const provider = 'openai-compatible';
    process.env.OPENAI_COMPATIBLE_BASE_URL = 'https://a.test/v1';
    await put({ provider, baseUrl: 'https://a.test/v1', apiKey: 'key-for-a', model: 'm' });
    await put({ provider, model: 'm2' });
    process.env.OPENAI_COMPATIBLE_BASE_URL = 'https://b.test/v1';

    openaiStyle.listModels.mockResolvedValue([]);
    await listModels({ provider });
    await listModels({ provider, baseUrl: 'https://b.test/v1' });
    const [saved, changed] = openaiStyle.listModels.mock.calls.map(([{ config }]) => config);
    expect(saved).toMatchObject({ baseUrl: 'https://a.test/v1', apiKey: 'key-for-a' });
    expect(changed).toMatchObject({ baseUrl: 'https://b.test/v1', apiKey: '' });
  });

  it('remembers the server when a key is saved without sending the URL', async () => {
    const provider = 'openai-compatible';
    process.env.OPENAI_COMPATIBLE_BASE_URL = 'https://a.test/v1';
    await put({ provider, apiKey: 'key-for-a', model: 'm' });
    expect(onDisk().providers[provider].baseUrl).toBe('https://a.test/v1');
  });

  it('converts a settings file from before multi-provider support', async () => {
    fs.writeFileSync(settingsPath, JSON.stringify({ geminiApiKey: 'old', model: 'old-model' }));
    await put({ provider: 'ollama', model: 'm' });
    expect(onDisk()).toEqual({
      provider: 'ollama',
      providers: { gemini: { apiKey: 'old', model: 'old-model' }, ollama: { model: 'm' } },
    });
  });

  it('never copies environment values to disk', async () => {
    process.env.GEMINI_API_KEY = 'env-key';
    process.env.GEMINI_MODEL = 'env-model';
    const res = await put({ provider: 'gemini' });
    expect(res.body.ready).toBe(true);
    expect(onDisk()).toEqual({ provider: 'gemini', providers: { gemini: {} } });
  });

  it('does not store submitted values that match the defaults', async () => {
    process.env.OLLAMA_BASE_URL = 'http://host.docker.internal:11434';
    process.env.GEMINI_API_KEY = 'env-key';
    await put({ provider: 'ollama', baseUrl: 'http://host.docker.internal:11434', model: 'm' });
    await put({ provider: 'gemini', model: 'gemini-2.5-flash' });
    expect(onDisk().providers).toEqual({ ollama: { model: 'm' }, gemini: {} });
  });

  it('writes atomically, creating the data directory if needed', async () => {
    fs.rmSync(tmpDir, { recursive: true });
    expect((await put({ provider: 'ollama', model: 'm' })).status).toBe(200);
    expect(fs.existsSync(settingsPath)).toBe(true);
    expect(fs.existsSync(`${settingsPath}.tmp`)).toBe(false);
  });
});

describe('POST /settings/models', () => {
  it('lists models using unsaved values and saves nothing', async () => {
    openaiStyle.listModels.mockResolvedValue(['a', 'b']);
    const res = await listModels({ provider: 'openai', apiKey: 'typed-key' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ models: ['a', 'b'] });
    expect(openaiStyle.listModels.mock.calls[0][0].config.apiKey).toBe('typed-key');
    expect(fs.existsSync(settingsPath)).toBe(false);
  });

  it('does not send a saved key to a different server', async () => {
    const provider = 'openai-compatible';
    openaiStyle.listModels.mockResolvedValue([]);
    await put({ provider, baseUrl: 'https://a.test/v1', apiKey: 'a-key', model: 'm' });
    await listModels({ provider, baseUrl: 'https://b.test/v1' });
    expect(openaiStyle.listModels.mock.calls[0][0].config.apiKey).toBe('');
  });

  it('passes on provider errors', async () => {
    openaiStyle.listModels.mockRejectedValue(new ProviderError("Can't reach LM Studio.", 502));
    const res = await listModels({ provider: 'lmstudio' });
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: "Can't reach LM Studio." });
  });

  it('rejects an unknown provider', async () => {
    expect((await listModels({ provider: 'nope' })).status).toBe(400);
  });
});
