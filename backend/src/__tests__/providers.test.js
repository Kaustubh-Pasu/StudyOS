const os = require('os');
const fs = require('fs');
const path = require('path');

jest.mock('../services/providers/openaiStyle');
jest.mock('../services/providers/ollama');

const openaiStyle = require('../services/providers/openaiStyle');
const ollama = require('../services/providers/ollama');
const { generateText, listModels } = require('../services/providers');

const ORIGINAL_ENV = process.env;
const messages = [{ role: 'user', content: 'Hello' }];
let tmpDir;

beforeEach(() => {
  jest.clearAllMocks();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-providers-'));
  process.env = { PATH: ORIGINAL_ENV.PATH, DATA_DIR: tmpDir };
});
afterEach(() => {
  process.env = ORIGINAL_ENV;
  fs.rmSync(tmpDir, { recursive: true });
});

function save(provider, values = {}) {
  const settings = { provider, providers: { [provider]: values } };
  fs.writeFileSync(path.join(tmpDir, 'settings.json'), JSON.stringify(settings));
}

describe('generateText', () => {
  it("calls the active provider's adapter with its settings", async () => {
    save('mistral', { apiKey: 'k', model: 'm' });
    openaiStyle.generate.mockResolvedValue('hi');
    expect(await generateText({ system: 'S', messages })).toBe('hi');
    expect(openaiStyle.generate).toHaveBeenCalledWith({
      config: {
        id: 'mistral',
        label: 'Mistral',
        apiKey: 'k',
        baseUrl: 'https://api.mistral.ai/v1',
        model: 'm',
      },
      system: 'S',
      messages,
      json: true,
    });
  });

  it.each([
    ['gemini', {}, 'Add your Google Gemini API key in Settings.'],
    ['openai-compatible', {}, 'Add the OpenAI-compatible server URL in Settings.'],
    ['ollama', {}, 'Choose a model for Local (Ollama) in Settings.'],
  ])('explains what %s is missing', async (provider, values, message) => {
    save(provider, values);
    await expect(generateText({ messages })).rejects.toMatchObject({ status: 400, message });
  });
});

describe('listModels', () => {
  it('uses unsaved values and does not need a model', async () => {
    ollama.listModels.mockResolvedValue(['a']);
    expect(await listModels('ollama', { baseUrl: 'http://box:1/' })).toEqual(['a']);
    expect(ollama.listModels.mock.calls[0][0].config.baseUrl).toBe('http://box:1');
  });

  it('still needs a key', async () => {
    await expect(listModels('openai')).rejects.toThrow('Add your OpenAI API key in Settings.');
  });
});
