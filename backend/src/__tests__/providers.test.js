const os = require('os');
const fs = require('fs');
const path = require('path');

jest.mock('../services/providers/openaiStyle');
jest.mock('../services/providers/ollama');

const openaiStyle = require('../services/providers/openaiStyle');
const ollama = require('../services/providers/ollama');
const { generateText, needsImageCheck, listModels } = require('../services/providers');
const { ProviderError } = require('../services/providers/errors');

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

  it('asks to choose a provider when none was chosen', async () => {
    expect(needsImageCheck()).toBe(false);
    await expect(generateText({ messages })).rejects.toMatchObject({
      status: 400,
      message: 'Choose an AI provider in Settings.',
    });
  });
});

describe('images', () => {
  const photo = { mimeType: 'image/jpeg', width: 10, height: 10, data: 'AAA' };
  const withPhoto = [{ role: 'user', content: 'Read this', images: [photo] }];
  const mistral = { apiKey: 'k', model: 'm' };

  it('sends them when the provider says that the model reads images', async () => {
    save('mistral', mistral);
    openaiStyle.readsImages.mockResolvedValue(true);
    openaiStyle.generate.mockResolvedValue('ok');
    expect(await generateText({ messages: withPhoto })).toBe('ok');
    expect(openaiStyle.generate.mock.calls[0][0].messages).toEqual(withPhoto);
  });

  it.each([
    ['says no', () => Promise.resolve(false),
      "m can't read images. Choose a model that can in Settings, or paste the text instead."],
    ["doesn't say", () => Promise.resolve(undefined), "StudyOS couldn't check whether this model reads images. "
      + 'Check the connection in Settings and try again, or paste the text instead.'],
    ["can't be asked", () => Promise.reject(new ProviderError('Down.')), "StudyOS couldn't check whether this model "
      + 'reads images. Check the connection in Settings and try again, or paste the text instead.'],
  ])('sends nothing when the provider %s', async (_what, answer, message) => {
    save('mistral', mistral);
    openaiStyle.readsImages.mockImplementation(answer);
    await expect(generateText({ messages: withPhoto })).rejects.toMatchObject({ message });
    expect(openaiStyle.generate).not.toHaveBeenCalled();
  });

  it('suggests an update for a server that runs on your own computer', async () => {
    save('ollama', { model: 'm' });
    ollama.readsImages.mockResolvedValue(undefined);
    await expect(generateText({ messages: withPhoto })).rejects.toThrow('update Local (Ollama) if it is old');
  });

  it("doesn't ask about images for a message without any", async () => {
    save('mistral', mistral);
    openaiStyle.generate.mockResolvedValue('ok');
    await generateText({ messages });
    expect(openaiStyle.readsImages).not.toHaveBeenCalled();
  });

  describe('that the provider refuses', () => {
    beforeEach(() => save('openai', mistral));
    const failWith = (error) => openaiStyle.generate.mockRejectedValue(error);

    it('gives the reason and what to do', async () => {
      failWith(new ProviderError('OpenAI returned an error (400): Invalid content type', 502, 400));
      await expect(generateText({ messages: withPhoto })).rejects.toMatchObject({
        status: 502,
        message: 'OpenAI returned an error (400): Invalid content type. '
          + 'This model may not read images. Try another model, or paste the text instead.',
      });
      expect(openaiStyle.readsImages).not.toHaveBeenCalled(); // OpenAI can't be asked
    });

    it.each([
      new ProviderError('OpenAI rejected the API key. Check it in Settings.', 400),
      new ProviderError("OpenAI's rate limit or quota was reached.", 429),
      new ProviderError('OpenAI returned an error (500).', 502, 500),
    ])('keeps another message: $message', async (error) => {
      failWith(error);
      await expect(generateText({ messages: withPhoto })).rejects.toBe(error);
    });

    it('keeps the message for text', async () => {
      const error = new ProviderError('OpenAI returned an error (400): Too long', 502, 400);
      failWith(error);
      await expect(generateText({ messages })).rejects.toBe(error);
    });
  });

  it.each([
    ['openai-compatible', { baseUrl: 'http://localhost:9', model: 'm' }, true],
    ['openai', mistral, false],
    ['gemini', mistral, false],
    ['ollama', { model: 'm' }, false],
  ])('needs the number check with %s: %s', (provider, values, expected) => {
    save(provider, values);
    expect(needsImageCheck()).toBe(expected);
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
