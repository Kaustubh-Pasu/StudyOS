// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import Settings from './Settings';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Settings', () => {
  it('offers the theme control and the AI provider form', async () => {
    const provider = { id: 'x', label: 'X', keyMode: 'none', baseUrl: '', model: '' };
    const body = { provider: 'x', ready: false, providers: [provider] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => body }));
    const setTheme = vi.fn();

    render(<Settings theme="light" setTheme={setTheme} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));

    expect(setTheme).toHaveBeenCalledWith('dark');
    screen.getByRole('heading', { name: 'AI provider' });
    await screen.findByLabelText('Provider');
  });
});
