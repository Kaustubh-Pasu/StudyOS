// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import Settings from './Settings';
import { API_BASE } from '../lib/api';

// Minimal stand-in for the Fetch API Response object — just enough shape
// for Settings.jsx's `if (!r.ok) throw ...; return r.json();` usage.
function jsonResponse(body, { ok = true } = {}) {
  return {
    ok,
    status: ok ? 200 : 400,
    json: () => Promise.resolve(body),
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Settings', () => {
  it('loads current settings on mount and reflects a saved key', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ hasGeminiKey: true, model: 'gemini-2.5-pro' }));
    vi.stubGlobal('fetch', mockFetch);

    render(<Settings />);

    await screen.findByText('A Gemini API key is currently saved.');

    expect(mockFetch).toHaveBeenCalledWith(`${API_BASE}/settings`);
    expect(screen.getByLabelText(/model/i).value).toBe('gemini-2.5-pro');
    // The key itself is never sent back by the server and must never appear here.
    expect(screen.getByLabelText(/gemini api key/i).value).toBe('');
  });

  it('shows a no-key message when none is saved yet', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ hasGeminiKey: false, model: null }));
    vi.stubGlobal('fetch', mockFetch);

    render(<Settings />);

    await screen.findByText(/No Gemini API key saved yet/);
  });

  it('saves the entered key via PUT and calls onSaved on success', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ hasGeminiKey: false, model: null }))
      .mockResolvedValueOnce(jsonResponse({ hasGeminiKey: true, model: null }));
    vi.stubGlobal('fetch', mockFetch);
    const onSaved = vi.fn();

    render(<Settings onSaved={onSaved} />);

    await screen.findByText(/No Gemini API key saved yet/);

    fireEvent.change(screen.getByLabelText(/gemini api key/i), {
      target: { value: 'my-test-key-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));

    const [url, options] = mockFetch.mock.calls[1];
    expect(url).toBe(`${API_BASE}/settings`);
    expect(options.method).toBe('PUT');
    expect(options.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(options.body)).toEqual({ geminiApiKey: 'my-test-key-123' });

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    await screen.findByText('Settings saved.');
  });

  it('shows the server error message when saving fails', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ hasGeminiKey: false, model: null }))
      .mockResolvedValueOnce(jsonResponse({ error: 'Gemini API key is required.' }, { ok: false }));
    vi.stubGlobal('fetch', mockFetch);
    const onSaved = vi.fn();

    render(<Settings onSaved={onSaved} />);
    await screen.findByText(/No Gemini API key saved yet/);

    fireEvent.change(screen.getByLabelText(/gemini api key/i), {
      target: { value: 'a-key' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    await screen.findByText('Gemini API key is required.');
    expect(onSaved).not.toHaveBeenCalled();
  });
});
