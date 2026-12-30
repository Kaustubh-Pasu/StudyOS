// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import AiProviderSettings from './AiProviderSettings';
import { API_BASE } from '../lib/api';

function provider(id, label, overrides = {}) {
  return {
    id,
    label,
    keyMode: 'required',
    hasKey: false,
    urlEditable: false,
    baseUrl: '',
    model: '',
    ...overrides,
  };
}

const SETTINGS = {
  provider: 'ollama',
  ready: true,
  providers: [
    provider('gemini', 'Google Gemini', { hasKey: true, model: 'gemini-x' }),
    provider('openai', 'OpenAI'),
    provider('ollama', 'Local (Ollama)', {
      keyMode: 'none',
      urlEditable: true,
      baseUrl: 'http://localhost:11434',
      model: 'llama-x',
    }),
    provider('openai-compatible', 'OpenAI-compatible', {
      keyMode: 'optional',
      hasKey: true,
      urlEditable: true,
      baseUrl: 'https://a.test/v1',
      model: 'custom-x',
    }),
  ],
};

function jsonResponse(body, ok = true) {
  return { ok, status: ok ? 200 : 400, json: () => Promise.resolve(body) };
}

let mockFetch;
beforeEach(() => {
  mockFetch = vi.fn().mockResolvedValueOnce(jsonResponse(SETTINGS));
  vi.stubGlobal('fetch', mockFetch);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderSettings(props) {
  render(<AiProviderSettings {...props} />);
  await screen.findByLabelText('Provider');
}

const choose = (id) => fireEvent.change(screen.getByLabelText('Provider'), { target: { value: id } });
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const saveButton = () => screen.getByRole('button', { name: 'Save' });
const modelOptions = () =>
  [...document.querySelectorAll('datalist option')].map((option) => option.value);
const lastBody = () => JSON.parse(mockFetch.mock.calls.at(-1)[1].body);

describe('fields', () => {
  it("shows the active provider's saved values", async () => {
    await renderSettings();
    expect(mockFetch.mock.calls[0][0]).toBe(`${API_BASE}/settings`);
    expect(screen.getByLabelText('Provider').value).toBe('ollama');
    expect(screen.getByLabelText('Server URL').value).toBe('http://localhost:11434');
    expect(screen.getByLabelText('Model').value).toBe('llama-x');
  });

  it.each([
    ['ollama', true, false],
    ['openai', false, true],
    ['openai-compatible', true, true],
  ])('shows only what %s needs', async (id, hasUrl, hasKeyField) => {
    await renderSettings();
    choose(id);
    expect(Boolean(screen.queryByLabelText('Server URL'))).toBe(hasUrl);
    expect(Boolean(screen.queryByLabelText(/^API key/))).toBe(hasKeyField);
  });

  it('clears the typed key, models and messages when switching provider', async () => {
    await renderSettings();
    choose('openai');
    type(/^API key/, 'typed');
    mockFetch.mockResolvedValueOnce(jsonResponse({ models: ['gpt-x'] }));
    click('Load models');
    await screen.findByText('Found 1 model.');

    choose('gemini');
    expect(screen.getByLabelText(/^API key/).value).toBe('');
    expect(screen.getByLabelText('Model').value).toBe('gemini-x');
    expect(modelOptions()).toEqual([]);
    expect(screen.queryByText('Found 1 model.')).toBeNull();
  });

  it('favors no provider on a first run', async () => {
    mockFetch.mockReset().mockResolvedValueOnce(jsonResponse({ ...SETTINGS, provider: null, ready: false }));
    await renderSettings();
    expect(screen.getByLabelText('Provider').selectedOptions[0].textContent).toBe('Choose a provider');
    expect(screen.queryByLabelText('Model')).toBeNull();
    expect(saveButton().disabled).toBe(true);

    choose('ollama');
    expect(screen.getByLabelText('Model').value).toBe('llama-x');
    expect(saveButton().disabled).toBe(false);
  });

  it('shows an error when settings cannot be loaded', async () => {
    mockFetch.mockReset().mockResolvedValueOnce(jsonResponse({}, false));
    render(<AiProviderSettings />);
    expect((await screen.findByRole('alert')).textContent).toBe('Failed to load settings.');
  });
});

describe('Load models', () => {
  it('uses the unsaved values and offers the result as suggestions', async () => {
    await renderSettings();
    type('Server URL', 'http://box:11434');
    mockFetch.mockResolvedValueOnce(jsonResponse({ models: ['a', 'b'] }));
    click('Load models');
    await screen.findByText('Found 2 models.');

    expect(mockFetch.mock.calls.at(-1)[0]).toBe(`${API_BASE}/settings/models`);
    expect(lastBody()).toEqual({ provider: 'ollama', baseUrl: 'http://box:11434' });
    expect(modelOptions()).toEqual(['a', 'b']);
  });

  it('says when there are no models', async () => {
    await renderSettings();
    mockFetch.mockResolvedValueOnce(jsonResponse({ models: [] }));
    click('Load models');
    await screen.findByText('No models found.');
  });

  it('shows the reason it failed', async () => {
    await renderSettings();
    mockFetch.mockResolvedValueOnce(jsonResponse({ error: "Can't reach Ollama." }, false));
    click('Load models');
    expect((await screen.findByRole('alert')).textContent).toBe("Can't reach Ollama.");
  });

  it('ignores an answer that arrives after switching provider', async () => {
    await renderSettings();
    let respond;
    mockFetch.mockReturnValueOnce(new Promise((resolve) => (respond = resolve)));
    click('Load models');
    choose('gemini');
    respond(jsonResponse({ models: ['llama-late'] }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Load models' }).disabled).toBe(false));
    await new Promise((resolve) => setTimeout(resolve));
    expect(modelOptions()).toEqual([]);
    expect(screen.queryByText(/Found/)).toBeNull();
  });
});

describe('Save', () => {
  it('needs a key, a URL and a model when the provider does', async () => {
    await renderSettings();
    choose('openai');
    expect(saveButton().disabled).toBe(true);
    type(/^API key/, 'k');
    expect(saveButton().disabled).toBe(true);
    type('Model', 'gpt-x');
    expect(saveButton().disabled).toBe(false);

    choose('gemini'); // its key is already saved
    expect(saveButton().disabled).toBe(false);

    choose('ollama');
    type('Server URL', ' ');
    expect(saveButton().disabled).toBe(true);
  });

  it('warns that changing the server drops its saved key', async () => {
    await renderSettings();
    choose('openai-compatible');
    type('Server URL', 'https://a.test/v2');
    expect(screen.queryByText(/saved key/)).toBeNull();
    type('Server URL', 'https://b.test/v1');
    screen.getByText("The saved key won't be used with a different server.");
    expect(saveButton().disabled).toBe(false);
  });

  it('sends the values, without a blank key, and reports success', async () => {
    const onSaved = vi.fn();
    await renderSettings({ onSaved });
    choose('gemini');
    type('Model', ' gemini-y ');
    mockFetch.mockResolvedValueOnce(jsonResponse({ ...SETTINGS, provider: 'gemini' }));
    click('Save');
    await screen.findByText('Settings saved.');

    const [url, options] = mockFetch.mock.calls.at(-1);
    expect(url).toBe(`${API_BASE}/settings`);
    expect(options.method).toBe('PUT');
    expect(lastBody()).toEqual({ provider: 'gemini', model: 'gemini-y' });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('clears the key field after saving it', async () => {
    await renderSettings();
    choose('openai');
    type(/^API key/, 'secret');
    type('Model', 'gpt-x');
    mockFetch.mockResolvedValueOnce(jsonResponse({ ...SETTINGS, provider: 'openai' }));
    click('Save');
    await screen.findByText('Settings saved.');
    expect(screen.getByLabelText(/^API key/).value).toBe('');
  });

  it('shows the server error', async () => {
    const onSaved = vi.fn();
    await renderSettings({ onSaved });
    mockFetch.mockResolvedValueOnce(jsonResponse({ error: 'Disk full.' }, false));
    click('Save');
    expect((await screen.findByRole('alert')).textContent).toBe('Disk full.');
    expect(onSaved).not.toHaveBeenCalled();
  });
});
