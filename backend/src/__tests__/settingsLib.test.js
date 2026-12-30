const os = require('os');
const fs = require('fs');
const path = require('path');

const {
  readSettings,
  writeSettings,
  activeProviderId,
  resolveConfig,
  missingField,
  normalizeBaseUrl,
} = require('../lib/settings');
const { PROVIDERS } = require('../services/providers/catalog');

const ORIGINAL_ENV = process.env;
let tmpDir;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-settings-lib-'));
  process.env = { ...ORIGINAL_ENV, DATA_DIR: tmpDir };
  for (const { env } of PROVIDERS) {
    for (const name of Object.values(env)) delete process.env[name];
  }
  delete process.env.AI_PROVIDER;
  delete process.env.AI_MODEL;
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function writeFile(content) {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  fs.writeFileSync(path.join(tmpDir, 'settings.json'), text);
}

describe('activeProviderId', () => {
  it('is empty until a provider is chosen', () => {
    expect(activeProviderId(readSettings())).toBeNull();
  });

  it('is Gemini for an install that only sets its key in the environment', () => {
    process.env.GEMINI_API_KEY = 'k';
    expect(activeProviderId(readSettings())).toBe('gemini');
    process.env.AI_PROVIDER = 'mistral';
    expect(activeProviderId(readSettings())).toBe('mistral');
  });

  it("doesn't choose another provider because its key is in the environment", () => {
    process.env.OPENAI_API_KEY = 'k';
    expect(activeProviderId(readSettings())).toBeNull();
  });

  it('prefers the saved provider over AI_PROVIDER', () => {
    process.env.AI_PROVIDER = 'mistral';
    expect(activeProviderId(readSettings())).toBe('mistral');
    writeFile({ provider: 'ollama' });
    expect(activeProviderId(readSettings())).toBe('ollama');
  });

  it.each([
    ['invalid JSON', '{oops'],
    ['an unknown provider', { provider: 'nope' }],
    ['a non-object', 'null'],
    ['a malformed providers map', { providers: 'x' }],
  ])('is empty for %s', (_label, content) => {
    writeFile(content);
    expect(activeProviderId(readSettings())).toBeNull();
    expect(resolveConfig('gemini').apiKey).toBe('');
  });
});

describe('legacy settings file', () => {
  it('is read as Gemini settings', () => {
    writeFile({ geminiApiKey: 'k', model: 'm' });
    expect(resolveConfig('gemini')).toMatchObject({ apiKey: 'k', model: 'm' });
    expect(activeProviderId(readSettings())).toBe('gemini');
  });

  it('keeps Gemini active even when AI_PROVIDER names another provider', () => {
    process.env.AI_PROVIDER = 'openai';
    writeFile({ geminiApiKey: 'k' });
    expect(activeProviderId(readSettings())).toBe('gemini');
  });

  it('is converted when written back', () => {
    writeFile({ geminiApiKey: 'k', model: 'm' });
    writeSettings(readSettings());
    const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf8'));
    expect(onDisk).toEqual({
      provider: 'gemini',
      providers: { gemini: { apiKey: 'k', model: 'm' } },
    });
  });
});

describe('resolveConfig', () => {
  it('uses catalog defaults when nothing is configured', () => {
    expect(resolveConfig('gemini').model).toBe('gemini-2.5-flash');
    expect(resolveConfig('lmstudio')).toEqual({
      id: 'lmstudio',
      label: 'LM Studio',
      apiKey: '',
      baseUrl: 'http://localhost:1234/v1',
      model: '',
    });
  });

  it('resolves overrides, then saved values, then the environment', () => {
    process.env.GEMINI_API_KEY = 'env-key';
    process.env.GEMINI_MODEL = 'env-model';
    expect(resolveConfig('gemini')).toMatchObject({ apiKey: 'env-key', model: 'env-model' });
    writeFile({ providers: { gemini: { apiKey: 'saved-key', model: 'saved-model' } } });
    expect(resolveConfig('gemini')).toMatchObject({ apiKey: 'saved-key', model: 'saved-model' });
    expect(resolveConfig('gemini', { apiKey: 'new', model: 'newer' })).toMatchObject({
      apiKey: 'new',
      model: 'newer',
    });
  });

  it('applies AI_MODEL only to the provider named by AI_PROVIDER', () => {
    process.env.AI_PROVIDER = 'mistral';
    process.env.AI_MODEL = 'x';
    expect(resolveConfig('mistral').model).toBe('x');
    expect(resolveConfig('openai').model).toBe('');
  });

  it('keeps the saved key for a blank key override, and resets a blank URL to the default', () => {
    writeFile({ providers: { openai: { apiKey: 'k' }, ollama: { baseUrl: 'http://box:11434' } } });
    expect(resolveConfig('openai', { apiKey: '  ' }).apiKey).toBe('k');
    expect(resolveConfig('ollama', { baseUrl: '' }).baseUrl).toBe('http://localhost:11434');
  });

  it('ignores a URL override for providers with a fixed URL', () => {
    expect(resolveConfig('openai', { baseUrl: 'https://b.test' }).baseUrl).toBe(
      'https://api.openai.com/v1'
    );
  });
});

describe('key and server pairing', () => {
  it('uses a saved key only for the origin it was saved with', () => {
    writeFile({ providers: { 'openai-compatible': { baseUrl: 'https://a.test/v1', apiKey: 'k' } } });
    expect(resolveConfig('openai-compatible', { baseUrl: 'https://a.test/v2' }).apiKey).toBe('k');
    expect(resolveConfig('openai-compatible', { baseUrl: 'https://b.test/v1' }).apiKey).toBe('');
    expect(resolveConfig('openai-compatible', { baseUrl: 'http://a.test/v1' }).apiKey).toBe('');
  });

  it('uses an environment key only for the environment URL', () => {
    process.env.OPENAI_COMPATIBLE_BASE_URL = 'https://a.test/v1';
    process.env.OPENAI_COMPATIBLE_API_KEY = 'env-key';
    expect(resolveConfig('openai-compatible').apiKey).toBe('env-key');
    writeFile({ providers: { 'openai-compatible': { baseUrl: 'https://b.test/v1' } } });
    expect(resolveConfig('openai-compatible').apiKey).toBe('');
  });
});

describe('normalizeBaseUrl', () => {
  it('trims spaces and trailing slashes', () => {
    expect(normalizeBaseUrl(' http://x:1/v1// ')).toBe('http://x:1/v1');
  });

  it.each(['localhost', 'localhost:1234', 'file:///etc/passwd'])('rejects %s', (value) => {
    expect(() => normalizeBaseUrl(value)).toThrow(/Server URL/);
  });

  it.each(['http://user:pass@x/v1', 'http://x/v1?a=1', 'http://x/v1#a'])(
    'rejects extra parts in %s',
    (value) => {
      expect(() => normalizeBaseUrl(value)).toThrow(
        "Server URL can't contain a username, password, ? or #."
      );
    }
  );
});

describe('missingField', () => {
  it('names the first thing a provider still needs', () => {
    expect(missingField(resolveConfig('openai'))).toBe('apiKey');
    expect(missingField(resolveConfig('openai-compatible'))).toBe('baseUrl');
    expect(missingField(resolveConfig('ollama'))).toBe('model');
    expect(missingField(resolveConfig('ollama', { model: 'x' }))).toBeNull();
  });
});
