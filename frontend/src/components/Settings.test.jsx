// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import Settings from './Settings';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Settings', () => {
  it('offers the theme control, the AI provider form and your data', async () => {
    const provider = { id: 'x', label: 'X', keyMode: 'none', baseUrl: '', model: '' };
    const body = { provider: 'x', ready: false, providers: [provider] };
    const storage = {
      folder: '/data',
      inDocker: false,
      files: [],
      counts: { courses: 0, concepts: 0, finished: 0 },
      environmentKeys: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (url) => ({
      ok: true,
      json: async () => (url.endsWith('/data') ? storage : body),
    })));
    const setTheme = vi.fn();

    render(<Settings theme="light" setTheme={setTheme} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));

    expect(setTheme).toHaveBeenCalledWith('dark');
    screen.getByRole('heading', { name: 'AI provider' });
    await screen.findByLabelText('Provider');
    await screen.findByText(/Stored on this computer/);
  });
});
