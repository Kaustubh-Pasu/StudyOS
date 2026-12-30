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

const COURSES = [{ id: 'c1', name: 'CS 101', conceptCount: 1 }];

const NO_WARNINGS = { assessments: [], fix: null };

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function respond(body, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

// Routes the dashboard's requests. `warnings` is one reply, or a list answered in
// order (the last repeats). A reply is a body, a promise of one, or an Error to fail with.
function stubApi({ warnings = NO_WARNINGS, courses = COURSES, schedule = SCHEDULE } = {}) {
  const replies = [].concat(warnings);
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    if (path === '/schedule/warnings') {
      const reply = await (replies.length > 1 ? replies.shift() : replies[0]);
      if (reply instanceof Error) throw reply;
      return respond(reply);
    }
    if (path === '/schedule/complete' || path === '/schedule/generate') return respond({ ok: true });
    if (path === '/schedule') return respond(schedule);
    if (path === '/courses') return respond(courses);
    if (path === '/todos') return respond([]);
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
    expect(banner.textContent).toContain("12 topics won't fit before your CS 101 exam Jul 10.");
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
    const fetchMock = stubApi({ warnings: [WARNINGS, NO_WARNINGS] });
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByRole('status');
    const before = callsTo(fetchMock, '/schedule/warnings').length;

    fireEvent.click(screen.getByRole('button', { name: 'Mark "Recursion" complete' }));

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(callsTo(fetchMock, '/schedule/warnings')).toHaveLength(before + 1);
    expect(callsTo(fetchMock, '/schedule/warnings').at(-1)[0]).toContain(`today=${TODAY}`);
  });

  it('keeps the last warning when a refresh fails', async () => {
    stubApi({ warnings: [WARNINGS, new Error('network down')] });
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByRole('status');

    fireEvent.click(screen.getByRole('button', { name: 'Mark "Recursion" complete' }));
    await screen.findByText('Completed');

    expect(screen.getByRole('status').textContent).toContain('12 topics');
  });

  it('ignores an older warnings response that arrives after a newer one', async () => {
    const slow = deferred();
    stubApi({ warnings: [slow.promise, NO_WARNINGS] });
    render(<Dashboard onAddCourse={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark "Recursion" complete' }));
    await waitFor(() => expect(screen.queryByText('Completed')).not.toBeNull());

    slow.resolve(WARNINGS);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('leaves out assessments that have no real date', async () => {
    const withDate = (id, name, date) => ({
      id, name, conceptCount: 1, assessments: [{ type: 'exam', date, description: '' }],
    });
    stubApi({
      courses: [
        withDate('a', 'ART 1', '2026-02-30'),
        withDate('b', 'BIO 1', 'TBD'),
        withDate('c', 'CS 101', '2026-07-10'),
      ],
    });
    render(<Dashboard onAddCourse={() => {}} />);

    const comingUp = await screen.findByRole('region', { name: 'Coming up' });
    expect(within(comingUp).getAllByRole('listitem')).toHaveLength(1);
    expect(comingUp.textContent).toContain('CS 101');
    within(comingUp).getByText('In 4d');
    expect(document.body.textContent).not.toContain('NaN');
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

  it('records work finished after midnight on the new day', async () => {
    const fetchMock = stubApi();
    render(<Dashboard onAddCourse={() => {}} />);
    const complete = await screen.findByRole('button', { name: 'Mark "Recursion" complete' });

    vi.setSystemTime(new Date('2026-07-07T00:05:00'));
    fireEvent.click(complete);

    await waitFor(() => expect(callsTo(fetchMock, '/schedule/warnings')).toHaveLength(2));
    const [, options] = callsTo(fetchMock, '/schedule/complete')[0];
    expect(JSON.parse(options.body)).toEqual({ date: TODAY, taskId: 't1', today: '2026-07-07' });
    expect(callsTo(fetchMock, '/schedule/warnings')[1][0]).toContain('today=2026-07-07');
  });
});

describe('finishing work', () => {
  it('can be taken back', async () => {
    const fetchMock = stubApi();
    render(<Dashboard onAddCourse={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark "Recursion" complete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark "Recursion" not done' }));

    await screen.findByRole('button', { name: 'Mark "Recursion" complete' });
    const [, options] = callsTo(fetchMock, '/schedule/complete').at(-1);
    expect(JSON.parse(options.body)).toEqual({ date: TODAY, taskId: 't1', today: TODAY, completed: false });
  });

  it('says so when the day is done', async () => {
    stubApi();
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByText(/1 topic left today/);
    fireEvent.click(screen.getByRole('button', { name: 'Mark "Recursion" complete' }));
    await screen.findByText(/Everything for today is done/);
  });
});

describe('a day without work', () => {
  it('names what is next', async () => {
    const [task] = SCHEDULE[TODAY];
    stubApi({ schedule: { '2026-07-08': [task, { ...task, id: 't2', conceptName: 'Trees' }] } });
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByText('Next up is Recursion on Wed, Jul 8, with 1 more topic.');
  });
});

describe('work left from earlier days', () => {
  const OVERDUE = { '2026-07-04': SCHEDULE[TODAY] };

  it('is planned again without AI', async () => {
    const fetchMock = stubApi({ schedule: OVERDUE });
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByText('1 topic left from earlier days');
    fireEvent.click(screen.getByRole('button', { name: 'Replan from today' }));

    await waitFor(() => expect(callsTo(fetchMock, '/schedule')).toHaveLength(2));
    const [, options] = callsTo(fetchMock, '/schedule/generate')[0];
    expect(JSON.parse(options.body)).toEqual({ today: TODAY });
    expect(callsTo(fetchMock, '/chat')).toHaveLength(0);
  });

  it('is only mentioned once when the warning offers to plan again', async () => {
    stubApi({ schedule: OVERDUE, warnings: { ...WARNINGS, fix: { action: 'reschedule' } } });
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByText('Replan to fit them in.');
    expect(screen.getAllByRole('button', { name: 'Replan from today' })).toHaveLength(1);
  });

  it('is not offered before setup, or when nothing is left', async () => {
    stubApi({ schedule: OVERDUE });
    render(<Dashboard needsSetup />);
    await screen.findByRole('button', { name: 'Finish setup' });
    expect(screen.queryByRole('button', { name: 'Replan from today' })).toBeNull();
    cleanup();

    stubApi();
    render(<Dashboard onAddCourse={() => {}} />);
    await screen.findByText('Recursion');
    expect(screen.queryByRole('button', { name: 'Replan from today' })).toBeNull();
  });
});

describe('when study days and hours are not set', () => {
  it.each([
    ['there is no plan', {}],
    ['a restored plan exists', SCHEDULE],
  ])('offers to finish setup when %s', async (_case, schedule) => {
    const onSetup = vi.fn();
    stubApi({ schedule });
    render(<Dashboard needsSetup onSetup={onSetup} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));
    expect(onSetup).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('No study plan yet')).toBeNull();
  });

  it('asks for a course first when there is none', async () => {
    stubApi({ schedule: {}, courses: [] });
    render(<Dashboard needsSetup />);
    await screen.findByRole('button', { name: 'Add a course' });
    expect(screen.queryByRole('button', { name: 'Finish setup' })).toBeNull();
  });
});
