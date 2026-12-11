// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import App from './App';

const BANNER = 'Choose an AI provider in Settings to enable syllabus parsing and chat.';

function stubSettings(ready) {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const mockFetch = vi.fn(async (url) =>
    url.endsWith('/settings')
      ? { ok: true, json: async () => ({ provider: 'gemini', ready, providers: [] }) }
      : { ok: false, status: 404, json: async () => ({}) }
  );
  vi.stubGlobal('fetch', mockFetch);
  return mockFetch;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AI provider banner', () => {
  it('appears when no provider is ready', async () => {
    stubSettings(false);
    render(<App />);
    await screen.findByText(BANNER);
  });

  it('stays hidden when a provider is ready', async () => {
    const mockFetch = stubSettings(true);
    render(<App />);
    await waitFor(() => expect(mockFetch.mock.calls.length).toBeGreaterThan(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.queryByText(BANNER)).toBeNull();
  });
});
