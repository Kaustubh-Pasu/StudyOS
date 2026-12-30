// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import TopicView from './TopicView';
import { announcePlanChange } from '../lib/useSchedule';
import { useFocus } from '../lib/focusTimer';

vi.mock('../lib/focusTimer', () => ({ useFocus: vi.fn(), SESSION_SAVED: 'studyos:session-saved' }));
vi.mock('./CardEditor', () => ({
  default: ({ conceptId, refreshKey }) => <p>{`Cards of ${conceptId}, version ${refreshKey}`}</p>,
}));

const TODAY = '2026-07-06';
const GUIDE = {
  summary: 'Putting things in order.',
  keyIdeas: ['Divide and merge.'],
  example: '<b>3, 1</b> becomes 1, 3',
  mistakes: [],
  questions: [{ question: 'Is merge sort stable?', answer: 'Yes, it is.' }],
};
const TOPIC = {
  id: 't1', name: 'Sorting', difficulty: 3, minutes: 90, courseId: 'cs', courseName: 'CS 101', moduleName: 'Arrays',
  status: 'planned', plannedOn: '2026-07-08', finishedOn: null, notes: 'Old notes', guide: null, secondsStudied: 2700,
  neighbors: { previous: { id: 't0', name: 'Dynamic arrays' }, next: null },
};
const DRAFT_KEY = 'studyos-notes-t1';

let topic; // what the server has
let replies; // 'METHOD /path' → { status, body } or a function that returns it
let start;
let storage;

const reply = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });

function setReply(key, status, body) {
  replies[key] = () => reply(status, body);
}

function sent(method, path) {
  return fetch.mock.calls
    .filter(([url, options]) => new URL(url).pathname === path && (options?.method ?? 'GET') === method)
    .map(([, options]) => options?.body && JSON.parse(options.body));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  });
  topic = { ...TOPIC };
  replies = {
    'GET /topics/t1': () => reply(200, { ...topic }),
    'GET /settings': () => reply(200, { ready: true }),
  };
  start = vi.fn();
  useFocus.mockReturnValue({ active: null, start });
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${new URL(url).pathname}`;
    return (await replies[key]?.()) ?? reply(200, { ok: true });
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(props = {}) {
  const view = render(<TopicView topicId="t1" onBack={() => {}} {...props} />);
  await screen.findByRole('heading', { name: 'Sorting' });
  return view;
}

const button = (name) => screen.getByRole('button', { name });
const click = (name) => fireEvent.click(button(name));
const notes = () => screen.getByRole('textbox', { name: 'Notes' });
const type = (value) => fireEvent.change(notes(), { target: { value } });

describe('TopicView', () => {
  it('shows where the topic is in the course and the plan', async () => {
    await open();
    screen.getByText('CS 101 · Arrays');
    screen.getByText('Planned for Wed, Jul 8');
    screen.getByText('45 min of 1 h 30 min studied');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByText('Dynamic arrays').tagName).toBe('B');
  });

  it('goes back, and to a neighbor when it can', async () => {
    const onBack = vi.fn();
    const onOpenTopic = vi.fn();
    await open({ onBack, onOpenTopic });
    click('Back');
    click('Dynamic arrays');
    expect(onBack).toHaveBeenCalled();
    expect(onOpenTopic).toHaveBeenCalledWith('t0');
  });

  it('offers another try when the topic could not be loaded', async () => {
    setReply('GET /topics/t1', 500, { error: 'Failed to read this topic.' });
    render(<TopicView topicId="t1" onBack={() => {}} />);
    await screen.findByText('Failed to read this topic.');
    setReply('GET /topics/t1', 200, topic);
    click('Try again');
    await screen.findByRole('heading', { name: 'Sorting' });
  });

  it('says when the topic is gone', async () => {
    setReply('GET /topics/t1', 404, { error: 'Topic not found.' });
    render(<TopicView topicId="t1" onBack={() => {}} />);
    await screen.findByText('This topic is gone');
    button('Back');
  });
});

describe('finishing and studying', () => {
  it('finishes a topic, tells the other screens and takes it back', async () => {
    const onPlanChange = vi.fn();
    window.addEventListener('studyos:plan-changed', onPlanChange);
    await open();
    topic = { ...TOPIC, status: 'finished', finishedOn: TODAY };
    click('Mark as done');
    await screen.findByText('Finished today');
    expect(onPlanChange).toHaveBeenCalledTimes(1);
    topic = { ...TOPIC };
    await waitFor(() => expect(button('Mark as not done').disabled).toBe(false));
    click('Mark as not done');
    await screen.findByText('Planned for Wed, Jul 8');
    expect(sent('PATCH', '/schedule/complete')).toEqual([
      { date: '2026-07-08', taskId: 't1', today: TODAY, completed: true },
      { date: '2026-07-08', taskId: 't1', today: TODAY, completed: false },
    ]);
    window.removeEventListener('studyos:plan-changed', onPlanChange);
  });

  it('keeps the status when finishing fails', async () => {
    setReply('PATCH /schedule/complete', 500, { error: 'Failed to update task.' });
    await open();
    click('Mark as done');
    await screen.findByText('Failed to update task.');
    screen.getByText('Planned for Wed, Jul 8');
  });

  it("can't finish a topic that isn't planned, and says why", async () => {
    topic = { ...TOPIC, status: 'unplanned', plannedOn: null };
    await open();
    expect(screen.queryByRole('button', { name: 'Mark as done' })).toBeNull();
    screen.getByText(/gets a day when your semester is planned/);
  });

  it('starts a focus timer for the topic', async () => {
    await open();
    click('Start focus timer');
    expect(start).toHaveBeenCalledWith({
      id: 't1', conceptName: 'Sorting', courseId: 'cs', courseName: 'CS 101', minutes: 90,
    });
  });

  it('shows the new study time once it is saved', async () => {
    useFocus.mockReturnValue({ active: { task: { id: 't1' } }, start });
    const { rerender } = await open();
    expect(button('Timer is on').disabled).toBe(true);
    topic = { ...TOPIC, secondsStudied: 5400 };
    useFocus.mockReturnValue({ active: null, start });
    rerender(<TopicView topicId="t1" onBack={() => {}} />);
    act(() => window.dispatchEvent(new Event('studyos:session-saved')));
    await screen.findByText('1 h 30 min of 1 h 30 min studied');
  });
});

describe('notes', () => {
  it('saves after a pause in typing', async () => {
    await open();
    type('New notes');
    screen.getByText('Not saved yet');
    await screen.findByText('Saved', {}, { timeout: 2000 });
    expect(sent('PUT', '/topics/t1/notes')).toEqual([{ notes: 'New notes' }]);
    expect(storage.size).toBe(0);
  });

  it('saves on blur, and sends text typed meanwhile only after the first', async () => {
    let finish;
    replies['PUT /topics/t1/notes'] = () => new Promise((resolve) => { finish = () => resolve(reply(200)); });
    await open();
    type('One');
    fireEvent.blur(notes());
    await screen.findByText('Saving…');
    type('One two');
    fireEvent.blur(notes());
    expect(sent('PUT', '/topics/t1/notes')).toHaveLength(1);
    await act(async () => finish());
    await waitFor(() => expect(sent('PUT', '/topics/t1/notes')).toEqual([{ notes: 'One' }, { notes: 'One two' }]));
    await act(async () => finish());
    await screen.findByText('Saved');
  });

  it('saves when the topic is left', async () => {
    const { unmount } = await open();
    type('Leaving');
    unmount();
    await waitFor(() => expect(sent('PUT', '/topics/t1/notes')).toEqual([{ notes: 'Leaving' }]));
  });

  it('keeps the text when saving fails, also for the next visit', async () => {
    setReply('PUT /topics/t1/notes', 500, { error: 'Failed to save your notes.' });
    const { unmount } = await open();
    type('Precious');
    fireEvent.blur(notes());
    expect((await screen.findByRole('alert')).textContent).toMatch(/Failed to save your notes\./);
    expect(notes().value).toBe('Precious');
    unmount();
    await waitFor(() => expect(JSON.parse(storage.get(DRAFT_KEY)).text).toBe('Precious'));

    setReply('PUT /topics/t1/notes', 200);
    await open();
    expect(notes().value).toBe('Precious');
    await waitFor(() => expect(storage.size).toBe(0));
  });

  it('saves again on request', async () => {
    setReply('PUT /topics/t1/notes', 500);
    await open();
    type('Precious');
    fireEvent.blur(notes());
    await screen.findByRole('alert');
    setReply('PUT /topics/t1/notes', 200);
    click('Save again');
    await screen.findByText('Saved');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("doesn't send notes that are too long, and keeps them", async () => {
    await open();
    type('a'.repeat(50_010));
    fireEvent.blur(notes());
    expect((await screen.findByRole('alert')).textContent).toMatch(/10 characters too long/);
    expect(sent('PUT', '/topics/t1/notes')).toEqual([]);
    expect(notes().value).toHaveLength(50_010);
  });

  it.each([
    ['a truncated body', async () => { throw new SyntaxError('Unexpected end of JSON input'); }],
    ['no revision', async () => ({ notes: 'Other' })],
    ['no text', async () => ({ revision: 'r2' })],
    ['text but a null revision', async () => ({ notes: 'Other', revision: null })],
  ])('keeps the draft without retrying a notes conflict with %s', async (_, json) => {
    topic = { ...TOPIC, notesRevision: 'r1' };
    replies['PUT /topics/t1/notes'] = () => {
      setReply('PUT /topics/t1/notes', 200, { revision: 'r3' });
      return { ok: false, status: 409, json };
    };
    await open();
    type('My notes');
    await act(async () => fireEvent.blur(notes()));
    expect(sent('PUT', '/topics/t1/notes')).toEqual([{ notes: 'My notes', revision: 'r1' }]);
    expect(screen.getByRole('alert').textContent).toMatch(/Failed to save your notes/);
    expect(notes().value).toBe('My notes');
    expect(JSON.parse(storage.get(DRAFT_KEY))).toEqual({ text: 'My notes', base: 'Old notes' });
  });

  it('retries with a null revision when another tab cleared the notes', async () => {
    topic = { ...TOPIC, notesRevision: 'r1' };
    replies['PUT /topics/t1/notes'] = () => {
      setReply('PUT /topics/t1/notes', 200, { revision: 'r2' });
      return reply(409, { notes: '', revision: null });
    };
    await open();
    type('My notes');
    fireEvent.blur(notes());
    await screen.findByText('Saved');
    expect(sent('PUT', '/topics/t1/notes').at(-1)).toEqual({ notes: 'My notes', revision: null });
  });

  it('keeps both texts when another tab changed the notes', async () => {
    topic = { ...TOPIC, notesRevision: 'r1' };
    let puts = 0;
    replies['PUT /topics/t1/notes'] = () => {
      puts += 1;
      if (puts > 1) return reply(200, { revision: 'r3' });
      return reply(409, { error: 'Changed.', notes: 'From the other tab', revision: 'r2' });
    };
    await open();
    type('From this tab');
    fireEvent.blur(notes());
    await waitFor(() => expect(notes().value).toBe('From the other tab\n\nFrom this tab'));
    await waitFor(() => expect(sent('PUT', '/topics/t1/notes').at(-1)).toEqual({
      notes: 'From the other tab\n\nFrom this tab', revision: 'r2',
    }));
    await screen.findByText('Saved');
  });

  it('takes an edit back even when the answer to saving it was lost', async () => {
    replies['PUT /topics/t1/notes'] = () => { throw new TypeError('Failed to fetch'); };
    await open();
    type('Oops');
    fireEvent.blur(notes());
    await screen.findByRole('alert');
    setReply('PUT /topics/t1/notes', 200);
    type('Old notes');
    fireEvent.blur(notes());
    await screen.findByText('Saved');
    expect(sent('PUT', '/topics/t1/notes').at(-1)).toEqual({ notes: 'Old notes' });
  });

  it('saves an edit back to the original text after the previous visit saves', async () => {
    topic = { ...TOPIC, notesRevision: 'r1' };
    let finish;
    replies['PUT /topics/t1/notes'] = () => new Promise((resolve) => {
      finish = () => resolve(reply(200, { revision: 'r2' }));
    });
    const { unmount } = await open();
    type('First visit');
    unmount();
    await open();
    type('Old notes');
    fireEvent.blur(notes());
    setReply('PUT /topics/t1/notes', 200, { revision: 'r3' });
    await act(async () => finish());
    await screen.findByText('Saved');
    expect(sent('PUT', '/topics/t1/notes')).toEqual([
      { notes: 'First visit', revision: 'r1' },
      { notes: 'Old notes', revision: 'r2' },
    ]);
    expect(storage.has(DRAFT_KEY)).toBe(false);
  });

  it('does not write back stale notes when a reopened topic has no browser draft', async () => {
    localStorage.setItem = () => { throw new Error('Full'); };
    topic = { ...TOPIC, notesRevision: 'r1' };
    let finish;
    replies['PUT /topics/t1/notes'] = () => new Promise((resolve) => {
      finish = () => resolve(reply(200, { revision: 'r2' }));
    });
    const { unmount } = await open();
    type('First visit');
    unmount();
    await open();
    setReply('PUT /topics/t1/notes', 200, { revision: 'r3' });
    await act(async () => finish());
    expect(sent('PUT', '/topics/t1/notes')).toEqual([{ notes: 'First visit', revision: 'r1' }]);
    expect(notes().value).toBe('First visit');
  });

  it('opens with the newest text while an older one was just saved', async () => {
    topic = { ...TOPIC, notesRevision: 'r1' };
    let finish;
    replies['PUT /topics/t1/notes'] = () => new Promise((resolve) => {
      finish = () => resolve(reply(200, { revision: 'r2' }));
    });
    const { unmount } = await open();
    type('First try');
    fireEvent.blur(notes());
    type('Second try');
    unmount();
    topic = { ...topic, notes: 'First try', notesRevision: 'r2' };
    await open();
    expect(notes().value).toBe('Second try');

    setReply('PUT /topics/t1/notes', 200, { revision: 'r3' });
    await act(async () => finish());
    expect(sent('PUT', '/topics/t1/notes')).toEqual([
      { notes: 'First try', revision: 'r1' },
      { notes: 'Second try', revision: 'r2' },
    ]);
    expect(notes().value).toBe('Second try');
    expect(storage.has(DRAFT_KEY)).toBe(false);
  });

  it('waits for the save of an earlier visit', async () => {
    let finish;
    replies['PUT /topics/t1/notes'] = () => new Promise((resolve) => { finish = () => resolve(reply(200)); });
    const { unmount } = await open();
    type('First visit');
    unmount();
    await open();
    type('Second visit');
    fireEvent.blur(notes());
    expect(sent('PUT', '/topics/t1/notes')).toEqual([{ notes: 'First visit' }]);
    await act(async () => finish());
    await waitFor(() => expect(sent('PUT', '/topics/t1/notes').at(-1)).toEqual({ notes: 'Second visit' }));
    await act(async () => finish());
    await screen.findByText('Saved');
  });

  it('asks AI for nothing while the notes could not be saved', async () => {
    setReply('PUT /topics/t1/notes', 500);
    await open();
    type('');
    fireEvent.click(await screen.findByRole('button', { name: 'Write a guide' }));
    await screen.findByText(/nothing was sent/);
    expect(sent('POST', '/topics/t1/guide')).toEqual([]);
  });

  it('works without browser storage', async () => {
    localStorage.setItem = () => { throw new Error('Full'); };
    localStorage.getItem = () => { throw new Error('Blocked'); };
    await open();
    type('Still fine');
    fireEvent.blur(notes());
    await screen.findByText('Saved');
  });

  it("isn't replaced when the topic is loaded again", async () => {
    await open();
    type('Typing');
    topic = { ...TOPIC, secondsStudied: 0 };
    act(announcePlanChange);
    await screen.findByText('0 min of 1 h 30 min studied');
    expect(notes().value).toBe('Typing');
  });
});

describe('guide', () => {
  it('writes a guide after saving the notes, and hides answers until asked for', async () => {
    setReply('POST /topics/t1/guide', 200, GUIDE);
    await open();
    type('Newest');
    fireEvent.click(await screen.findByRole('button', { name: 'Write a guide' }));
    await screen.findByText('Putting things in order.');
    const order = fetch.mock.calls.map(([url, options]) => `${options?.method} ${new URL(url).pathname}`);
    expect(order.indexOf('PUT /topics/t1/notes')).toBeLessThan(order.indexOf('POST /topics/t1/guide'));
    screen.getByText('<b>3, 1</b> becomes 1, 3');
    expect(screen.queryByText('Common mistakes')).toBeNull();

    const answer = screen.getByText('Yes, it is.');
    expect(answer.hidden).toBe(true);
    click('Show answer');
    expect(answer.hidden).toBe(false);
    click('Hide answer');
    expect(answer.hidden).toBe(true);
  });

  it('keeps the old guide when a new one fails', async () => {
    topic = { ...TOPIC, guide: GUIDE };
    setReply('POST /topics/t1/guide', 502, { error: 'The provider failed.' });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new one' }));
    await screen.findByText('The provider failed.');
    screen.getByText('Putting things in order.');
  });

  it('explains how to turn AI on, and still shows a guide there is', async () => {
    setReply('GET /settings', 200, { ready: false });
    const { unmount } = await open();
    await screen.findByText('Guides need an AI provider');
    expect(screen.queryByRole('button', { name: 'Suggest cards' })).toBeNull();
    unmount();
    topic = { ...TOPIC, guide: GUIDE };
    await open();
    screen.getByText('Putting things in order.');
    expect(screen.queryByText('Guides need an AI provider')).toBeNull();
  });
});

describe('suggested cards', () => {
  const CARDS = [{ front: 'Q1', back: 'A1' }, { front: 'Q2', back: 'A2' }];

  async function suggest() {
    setReply('POST /topics/t1/cards/suggest', 200, { cards: CARDS });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest cards' }));
    return screen.findByRole('region', { name: 'Choose the cards to keep' });
  }

  it('adds the chosen ones and shows them', async () => {
    const panel = await suggest();
    fireEvent.click(within(panel).getByRole('checkbox', { name: /Q1/ }));
    click('Add 1 card');
    await screen.findByText('Added 1 card.');
    expect(sent('POST', '/cards')).toEqual([{ conceptId: 't1', cards: [CARDS[1]], today: TODAY }]);
    screen.getByText('Cards of t1, version 1');
    expect(document.activeElement).toBe(button('Suggest cards'));
  });

  it('needs at least one, and can be cancelled', async () => {
    const panel = await suggest();
    within(panel).getAllByRole('checkbox').forEach((box) => fireEvent.click(box));
    expect(button('Add 0 cards').disabled).toBe(true);
    click('Cancel');
    expect(screen.queryByText('Q1')).toBeNull();
    expect(sent('POST', '/cards')).toEqual([]);
  });

  it('keeps the choice when adding fails', async () => {
    setReply('POST /cards', 500);
    const panel = await suggest();
    fireEvent.click(within(panel).getByRole('checkbox', { name: /Q1/ }));
    click('Add 1 card');
    await screen.findByText('Failed to add these cards. Try again.');
    expect(within(panel).getByRole('checkbox', { name: /Q1/ }).checked).toBe(false);
    expect(button('Add 1 card').disabled).toBe(false);
  });

  it('says why suggesting failed', async () => {
    setReply('POST /topics/t1/cards/suggest', 429, { error: 'Too many requests.' });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest cards' }));
    await screen.findByText('Too many requests.');
  });
});
