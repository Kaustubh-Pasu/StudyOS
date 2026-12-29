// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { API_BASE } from '../lib/api';
import { FocusProvider, useFocus } from '../lib/focusTimer';
import FocusBar from './FocusBar';

const ARRAYS = { id: 't1', conceptName: 'Arrays', courseId: 'c1', courseName: 'CS 101', minutes: 45 };
const TREES = { id: 't2', conceptName: 'Trees', courseId: 'c1', courseName: 'CS 101' };

let answers; // what the backend answers to 'METHOD /path': a status, or one for each request
let requests;

function stubBackend() {
  answers = {};
  requests = [];
  vi.stubGlobal('fetch', vi.fn(async (url, { method, body }) => {
    const route = `${method} ${url.slice(API_BASE.length)}`;
    requests.push({ route, body: JSON.parse(body) });
    const answer = Array.isArray(answers[route]) ? answers[route].shift() : answers[route];
    const status = answer ?? 200;
    if (status === 'offline') throw new TypeError('Failed to fetch');
    return { ok: status < 400, status, json: async () => (status < 400 ? {} : { error: `Error ${status}.` }) };
  }));
}

const saves = () => requests.filter(({ route }) => route === 'POST /sessions').map(({ body }) => body);

function Starters() {
  const { start } = useFocus();
  return [ARRAYS, TREES].map((task) => (
    <button key={task.id} type="button" onClick={() => start(task)}>Study {task.conceptName}</button>
  ));
}

function open(props = {}) {
  return render(
    <FocusProvider>
      <main tabIndex={-1}><Starters /></main>
      <FocusBar onOpenTopic={() => {}} onFinished={() => {}} {...props} />
    </FocusProvider>
  );
}

const press = (name, scope = screen) => act(async () => {
  fireEvent.click(scope.getByRole('button', { name }));
});
// The clock ticks again only once React has drawn the last tick, so the last second is apart.
async function wait(seconds) {
  if (seconds > 1) await act(() => vi.advanceTimersByTimeAsync((seconds - 1) * 1000));
  await act(() => vi.advanceTimersByTimeAsync(Math.min(seconds, 1) * 1000));
}
const bar = () => screen.queryByRole('region', { name: 'Focus timer' });
const enterFocusMode = async () => {
  await press(/^Open focus mode/);
  return within(screen.getByRole('dialog'));
};

beforeEach(() => {
  localStorage.clear();
  document.title = 'StudyOS';
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-07-06T12:00:00'));
  stubBackend();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the running timer', () => {
  it('shows nothing until a topic is started', async () => {
    open();
    expect(bar()).toBeNull();
    await press('Study Arrays');
    await wait(65);
    expect(bar().textContent).toContain('Arrays');
    expect(bar().textContent).toContain('1:05');
  });

  it('shows the time in the page title, and puts the title back', async () => {
    open();
    await press('Study Arrays');
    await wait(65);
    expect(document.title).toBe('1:05 · Arrays');
    await press('Pause');
    expect(document.title).toBe('Paused · Arrays');
    await press('Stop and save');
    expect(document.title).toBe('StudyOS');
  });

  it('pauses and resumes', async () => {
    open();
    await press('Study Arrays');
    await wait(60);
    await press('Pause');
    await wait(600);
    expect(bar().textContent).toContain('1:00');
    await press('Resume');
    await wait(5);
    expect(bar().textContent).toContain('1:05');
  });

  it('goes on after a reload', async () => {
    const page = open();
    await press('Study Arrays');
    page.unmount();
    vi.setSystemTime(new Date('2026-07-06T12:30:00'));
    open();
    expect(bar().textContent).toContain('30:00');
  });

  it.each(['not json', '{"timer":{"task":null}}', '[]', '{"timer":7,"unsaved":{}}'])(
    'ignores unreadable storage: %s',
    (stored) => {
      localStorage.setItem('studyos-focus', stored);
      open();
      expect(bar()).toBeNull();
    }
  );

  it('resumes when the same topic is started again', async () => {
    open();
    await press('Study Arrays');
    await wait(120);
    await press('Pause');
    await press('Study Arrays');
    await wait(1);
    expect(bar().textContent).toContain('2:01');
    expect(saves()).toEqual([]);
  });
});

describe('saving', () => {
  it('saves the time and stops, without finishing the topic', async () => {
    open();
    await press('Study Arrays');
    await wait(150);
    await press('Stop and save');
    expect(requests).toEqual([{
      route: 'POST /sessions',
      body: {
        conceptId: 't1',
        courseId: 'c1',
        startedAt: new Date('2026-07-06T12:00:00').toISOString(),
        seconds: 150,
        today: '2026-07-06',
      },
    }]);
    expect(bar()).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Saved 2 min on Arrays.');
    expect(document.activeElement).toBe(screen.getByRole('main'));
    await wait(10);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('saves nothing under a minute', async () => {
    open();
    await press('Study Arrays');
    await wait(59);
    await press('Stop and save');
    expect(requests).toEqual([]);
    expect(screen.getByRole('status').textContent).toMatch(/Less than a minute on Arrays/);
  });

  it('saves the first topic when another is started', async () => {
    open();
    await press('Study Arrays');
    await wait(120);
    await press('Study Trees');
    expect(saves()).toMatchObject([{ conceptId: 't1', seconds: 120 }]);
    expect(bar().textContent).toContain('Trees');
    expect(bar().textContent).toContain('0:00');
  });

  it('keeps the time of a failed save, over a reload too', async () => {
    answers['POST /sessions'] = ['offline', 500, 500];
    const page = open();
    await press('Study Arrays');
    await wait(120);
    await press('Study Trees');
    expect(screen.getByRole('alert').textContent).toMatch(/2 min on Arrays not saved yet.*Can't reach StudyOS/);
    expect(bar().textContent).toContain('Trees');

    await press('Try again');
    expect(screen.getByRole('alert').textContent).toMatch(/Error 500/);

    page.unmount();
    open();
    await wait(0);
    expect(screen.getByRole('alert').textContent).toMatch(/2 min on Arrays not saved yet/);

    await press('Try again');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(new Set(saves().map((body) => body.startedAt)).size).toBe(1);
    expect(saves().at(-1).seconds).toBe(120);
  });

  it('can give up on time that cannot be saved', async () => {
    answers['POST /sessions'] = 500;
    const page = open();
    await press('Study Arrays');
    await wait(120);
    await press('Stop and save');
    await press('Discard');
    expect(screen.queryByRole('alert')).toBeNull();
    page.unmount();
    open();
    expect(saves()).toHaveLength(1);
  });

  it('counts the time for the course when the topic was deleted meanwhile', async () => {
    answers['POST /sessions'] = [404, 201];
    open();
    await press('Study Arrays');
    await wait(120);
    await press('Stop and save');
    expect(saves().at(-1)).toMatchObject({ conceptId: null, courseId: 'c1', seconds: 120 });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('gives up when the course was deleted too, and says so', async () => {
    answers['POST /sessions'] = [404, 404];
    const page = open();
    await press('Study Arrays');
    await wait(120);
    await press('Stop and save');
    expect(screen.getByRole('status').textContent).toMatch(/were deleted/);
    page.unmount();
    open();
    expect(saves()).toHaveLength(2);
  });
});

describe('several tabs', () => {
  it("doesn't discard or save the timer another tab started since", async () => {
    open();
    await press('Study Arrays');
    await wait(120);
    const stored = JSON.parse(localStorage.getItem('studyos-focus'));
    stored.timer = { ...stored.timer, startedAt: Date.now(), task: { ...stored.timer.task, id: 'g', conceptName: 'Graphs' } };
    localStorage.setItem('studyos-focus', JSON.stringify(stored));
    await press('Stop and save');
    expect(bar().textContent).toContain('Graphs');
    expect(saves()).toEqual([]);
  });

  it('does not save a timer that another tab already stopped', async () => {
    open();
    await press('Study Arrays');
    await wait(120);
    localStorage.setItem('studyos-focus', JSON.stringify({ timer: null, unsaved: [] }));
    await press('Stop and save');
    expect(requests).toEqual([]);
    expect(bar()).toBeNull();
  });

  it('follows a change made in another tab', async () => {
    open();
    await press('Study Arrays');
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage'));
    });
    expect(bar()).toBeNull();
  });
});

describe('finishing the topic', () => {
  it('marks it finished, saves the time and says so', async () => {
    const onFinished = vi.fn();
    open({ onFinished });
    await press('Study Arrays');
    await wait(120);
    await press('Finish topic');
    expect(requests.map(({ route }) => route)).toEqual(['PATCH /schedule/complete', 'POST /sessions']);
    expect(requests[0].body).toEqual({ date: '2026-07-06', taskId: 't1', today: '2026-07-06' });
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(bar()).toBeNull();
  });

  it('keeps the timer when that fails', async () => {
    answers['PATCH /schedule/complete'] = [500, 404];
    const onFinished = vi.fn();
    open({ onFinished });
    await press('Study Arrays');
    await wait(120);
    await press('Finish topic');
    expect(screen.getByRole('alert').textContent).toBe('Error 500.');
    await press('Finish topic');
    expect(screen.getByRole('alert').textContent).toMatch(/no longer in your plan/);
    expect(onFinished).not.toHaveBeenCalled();
    expect(saves()).toEqual([]);
    await wait(5);
    expect(bar().textContent).toContain('2:05');
  });
});

describe('the focus mode', () => {
  it('opens over the page, and Escape gives focus back', async () => {
    open();
    await press('Study Arrays');
    screen.getByRole('button', { name: /^Open focus mode/ }).focus();
    await enterFocusMode();
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Arrays' }));
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Open focus mode/ }));
    expect(bar()).not.toBeNull();
  });

  it('keeps Tab inside', async () => {
    open();
    await press('Study Arrays');
    const mode = await enterFocusMode();
    const buttons = mode.getAllByRole('button');
    buttons.at(-1).focus();
    fireEvent.keyDown(document.activeElement, { key: 'Tab' });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(buttons.at(-1));
  });

  it('runs a round, a break, and waits for the next round', async () => {
    open();
    await press('Study Arrays');
    const mode = await enterFocusMode();
    await press('25 minutes of study, 5 minutes of break', mode);
    expect(mode.getByRole('timer').textContent).toBe('25:00');
    await wait(25 * 60);
    expect(mode.getByText('Break')).toBeTruthy();
    expect(mode.getByRole('timer').textContent).toBe('5:00');
    await wait(5 * 60);
    expect(mode.getByText('Break over')).toBeTruthy();
    await wait(600);
    await press('Start round 2', mode);
    await wait(60);
    await press('Stop and save', mode);
    expect(saves()).toMatchObject([{ seconds: 26 * 60 }]);
  });

  it('starts the next timer in the mode chosen last', async () => {
    open();
    await press('Study Arrays');
    const mode = await enterFocusMode();
    await press('50 minutes of study, 10 minutes of break', mode);
    await press('Stop and save', mode);
    await press('Study Trees');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bar().textContent).toContain('50:00');
  });

  it('asks before it discards time', async () => {
    open();
    await press('Study Arrays');
    await wait(180);
    const mode = await enterFocusMode();
    await press('Discard', mode);
    expect(bar()).not.toBeNull();
    await press('Discard 3 min?', mode);
    expect(bar()).toBeNull();
    expect(requests).toEqual([]);
  });

  it('remembers that the chime is off', async () => {
    const page = open();
    await press('Study Arrays');
    await press('Chime on', await enterFocusMode());
    page.unmount();
    open();
    const mode = await enterFocusMode();
    expect(mode.getByRole('button', { name: 'Chime off' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('opens the topic page', async () => {
    const onOpenTopic = vi.fn();
    open({ onOpenTopic });
    await press('Study Arrays');
    await press('Open topic page', await enterFocusMode());
    expect(onOpenTopic).toHaveBeenCalledWith('t1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the chime', () => {
  let played;

  beforeEach(() => {
    played = 0;
    const node = () => ({
      frequency: {},
      gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect: (next) => next,
      start: () => { played += 1; },
      stop() {},
    });
    vi.stubGlobal('AudioContext', class {
      state = 'running';
      currentTime = 0;
      resume = async () => {};
      createOscillator = node;
      createGain = node;
    });
  });

  it('sounds once at the end of a round and of a break, unless it is off', async () => {
    open();
    await press('Study Arrays');
    const mode = await enterFocusMode();
    await press('25 minutes of study, 5 minutes of break', mode);
    await wait(25 * 60 + 30);
    expect(played).toBe(2); // two notes
    await wait(5 * 60);
    expect(played).toBe(4);
    await press('Chime on', mode);
    await press('Start round 2', mode);
    await wait(25 * 60);
    expect(played).toBe(4);
  });
});
