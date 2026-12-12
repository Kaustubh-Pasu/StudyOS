// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import App from './App';
import { API_BASE } from './lib/api';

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

describe('changing your data in Settings', () => {
  const COURSE = { id: 'bio', name: 'BIO 110' };
  const STORAGE = {
    folder: '/data',
    inDocker: false,
    files: [],
    counts: { courses: 1, concepts: 1, finished: 0 },
    environmentKeys: [],
  };
  const PREVIEW = {
    exportedAt: null,
    hasPreferences: false,
    courses: [{ ...COURSE, conceptCount: 1, finishedCount: 0, status: 'new' }],
  };

  // A small stand-in for the server: importing adds the course, deleting clears it.
  function stubServer(courses) {
    stubSettings(true);
    const ok = (body) => ({ ok: true, json: async () => body });
    const routes = {
      'GET /settings': () => ok({ provider: 'x', ready: true, providers: [{ id: 'x', label: 'X', keyMode: 'none', baseUrl: '', model: '' }] }),
      'GET /courses': () => ok(courses),
      'GET /data': () => ok(STORAGE),
      'POST /data/import/preview': () => ok(PREVIEW),
      'POST /data/import': () => {
        courses = [COURSE];
        return ok({ courseCount: 1, planned: true });
      },
      'DELETE /data': () => {
        courses = [];
        return ok({ ok: true });
      },
    };
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      const path = url.slice(API_BASE.length).split('?')[0];
      const route = routes[`${options?.method ?? 'GET'} ${path}`];
      return route ? route() : { ok: false, status: 404, json: async () => ({}) };
    }));
  }

  async function openSettings() {
    render(<App />);
    await screen.findByRole('heading', { name: /Add a Course|Courses/ }); // the landing screen
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByText(/Stored on this computer/);
  }

  it('lists an imported course in the sidebar right away', async () => {
    stubServer([]);
    await openSettings();
    const file = new File(['{}'], 'a.json');
    file.text = async () => '{}'; // jsdom doesn't implement it
    fireEvent.change(screen.getByLabelText('Export file to import'), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 course' }));
    await screen.findByRole('button', { name: 'BIO 110' });
  });

  it('opens the create screen with the system theme after deleting everything', async () => {
    stubServer([COURSE]);
    await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    fireEvent.change(screen.getByLabelText(/Type delete/), { target: { value: 'delete' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));

    await screen.findByRole('heading', { name: 'Add a Course' });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.activeElement).toBe(screen.getByRole('main'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'BIO 110' })).toBeNull());
  });
});

describe('the setup link in the sidebar', () => {
  // `preferencesOk` is whether study hours are saved.
  function stubSetup({ courses, preferencesOk }) {
    stubSettings(true);
    const fetchMock = vi.fn(async (url) => {
      const path = url.slice(API_BASE.length).split('?')[0];
      if (path === '/preferences') return { ok: preferencesOk, json: async () => ({}) };
      if (path === '/settings') return { ok: true, json: async () => ({ ready: true }) };
      if (path === '/courses') return { ok: true, json: async () => courses };
      if (path === '/chat') return { ok: true, json: async () => ({ message: 'Which days?' }) };
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);
    window.HTMLElement.prototype.scrollIntoView = vi.fn(); // jsdom lacks it; the chat calls it
    return fetchMock;
  }

  const COURSES = [{ id: 'bio', name: 'BIO 110' }];
  const firstChatMessage = (fetchMock) => {
    const [, options] = fetchMock.mock.calls.find(([url]) => url.endsWith('/chat'));
    return JSON.parse(options.body).messages[0].content;
  };

  it('offers to finish setup when there are courses but no study hours', async () => {
    const fetchMock = stubSetup({ courses: COURSES, preferencesOk: false });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));
    await screen.findByText('Which days?');
    expect(firstChatMessage(fetchMock)).toContain("Let's set up my study preferences");
    expect(screen.queryByRole('button', { name: 'Revisit setup' })).toBeNull();
  });

  it('offers to revisit setup once study hours are saved', async () => {
    const fetchMock = stubSetup({ courses: COURSES, preferencesOk: true });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisit setup' }));
    await screen.findByText('Which days?');
    expect(firstChatMessage(fetchMock)).toContain('review and update my existing study preferences');
    expect(screen.queryByRole('button', { name: 'Finish setup' })).toBeNull();
  });

  it('offers neither before there is a course', async () => {
    stubSetup({ courses: [], preferencesOk: false });
    render(<App />);
    await screen.findByRole('heading', { name: 'Add a Course' });
    expect(screen.queryByRole('button', { name: /setup/ })).toBeNull();
  });
});
