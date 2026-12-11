// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react';
import Dashboard from './Dashboard';

const TODAY = '2026-07-06';

const WARNINGS = {
  assessments: [
    {
      courseId: 'c1',
      courseName: 'CS 101',
      type: 'exam',
      date: '2026-07-10',
      description: '',
      conceptCount: 12,
    },
  ],
  fix: { action: 'increase_hours', dailyHours: 3.5 },
};

const SCHEDULE = {
  [TODAY]: [
    {
      id: 't1',
      conceptName: 'Recursion',
      courseName: 'CS 101',
      courseId: 'c1',
      difficulty: 3,
      completed: false,
    },
  ],
};

function respond(body, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

// Routes the dashboard's requests; `warnings` is a body, or an Error to fail with.
function stubApi({ warnings = { assessments: [], fix: null } } = {}) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    if (path === '/schedule/warnings') {
      if (warnings instanceof Error) throw warnings;
      return respond(warnings);
    }
    if (path === '/schedule/complete') return respond({ ok: true });
    if (path === '/schedule') return respond(SCHEDULE);
    if (path === '/courses') return respond([{ id: 'c1', name: 'CS 101', conceptCount: 1 }]);
    if (path === '/chat') return respond({ message: 'What changed?' });
    return respond({}, false);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function callsTo(fetchMock, path) {
  return fetchMock.mock.calls.filter(([url]) => url.split('?')[0].endsWith(path));
}

beforeEach(() => {
  window.HTMLElement.prototype.scrollIntoView = vi.fn(); // jsdom lacks it; the chat modal calls it
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Dashboard', () => {
  it('shows the warning and opens the reschedule window from it', async () => {
    stubApi({ warnings: WARNINGS });
    render(<Dashboard onAddCourse={() => {}} />);

    const banner = await screen.findByRole('status');
    expect(banner.textContent).toContain("12 concepts won't fit before your CS 101 exam Jul 10.");
    expect(banner.textContent).toContain('3.5 h/day would cover them.');

    fireEvent.click(within(banner).getByRole('button', { name: 'Reschedule' }));
    await screen.findByRole('dialog', { name: 'Reschedule Assistant' });
  });

  it('asks for warnings with the local date', async () => {
    const fetchMock = stubApi({ warnings: WARNINGS });
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByRole('status');

    expect(callsTo(fetchMock, '/schedule/warnings')[0][0]).toContain(`?today=${TODAY}`);
    expect(callsTo(fetchMock, '/courses')[0][0]).toContain(`?today=${TODAY}`);
  });

  it('still shows the plan when warnings fail to load', async () => {
    stubApi({ warnings: new Error('network down') });
    render(<Dashboard onAddCourse={() => {}} />);

    await screen.findByText('Recursion');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('refreshes the warning after a task is finished', async () => {
    const fetchMock = stubApi({ warnings: WARNINGS });
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByRole('status');
    const before = callsTo(fetchMock, '/schedule/warnings').length;

    fireEvent.click(screen.getByRole('button', { name: 'Mark "Recursion" complete' }));

    await waitFor(() =>
      expect(callsTo(fetchMock, '/schedule/warnings').length).toBe(before + 1),
    );
    expect(callsTo(fetchMock, '/schedule/warnings').at(-1)[0]).toContain(`today=${TODAY}`);
  });

  it('sends the local date when finishing a task', async () => {
    const fetchMock = stubApi();
    render(<Dashboard onAddCourse={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Mark "Recursion" complete' }));

    await waitFor(() => expect(callsTo(fetchMock, '/schedule/complete')).toHaveLength(1));
    const [, options] = callsTo(fetchMock, '/schedule/complete')[0];
    expect(options.method).toBe('PATCH');
    expect(JSON.parse(options.body)).toEqual({ date: TODAY, taskId: 't1', today: TODAY });
  });
});
