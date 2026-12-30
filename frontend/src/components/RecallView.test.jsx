// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { localToday } from '../lib/today';
import { PLAN_CHANGED } from '../lib/useSchedule';
import RecallView from './RecallView';
import RecallPrompt from './RecallPrompt';

const TOPIC = {
  id: 'first', kind: 'topic', courseId: 'math', courseName: 'Math', conceptId: 'sets', conceptName: 'Sets',
  front: 'Explain "Sets" from memory.', back: 'A collection of distinct objects.',
  reps: 2, lapses: 0, dueOn: '2027-01-01',
  intervals: { again: '1 day', hard: '2 days', good: '3 days', easy: '5 days' },
};
const QUESTION = { ...TOPIC, kind: 'card', id: 'second', front: 'How many elements in {}?', back: 'Zero' };

function response(body, ok = true) {
  return { ok, json: async () => body };
}

function load(cards, ready = false, due = cards.length) {
  fetch.mockResolvedValueOnce(response({ cards, due, nextDue: null }));
  if (cards.includes(TOPIC)) fetch.mockResolvedValueOnce(response({ ready }));
  const onOpenTopic = vi.fn();
  render(<RecallView onOpenTopic={onOpenTopic} />);
  return onOpenTopic;
}

function press(key, target = window) {
  fireEvent.keyDown(target, { key });
}

beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Recall', () => {
  it.each([
    ['sidebar', <aside className="sidebar"><nav><button>Today</button></nav></aside>],
    ['palette', <button className="palette-launch">Search</button>],
  ])('moves focus from the %s to the first question so Space reveals it', async (_name, control) => {
    render(control);
    screen.getByRole('button').focus();
    load([QUESTION]);
    expect(await screen.findByText(QUESTION.front)).toBe(document.activeElement);
    press(' ', document.activeElement);
    expect(screen.getByText(QUESTION.back)).toBeTruthy();
  });

  it('refreshes an idle view after plan changes and on return, leaving a session alone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T22:00:00'));
    load([]);
    fetch.mockResolvedValueOnce(response({ due: 0, cards: [], nextDue: '2027-01-02' }))
      .mockResolvedValueOnce(response({ due: 0, cards: [], nextDue: null }))
      .mockResolvedValueOnce(response({ due: 1, cards: [QUESTION] }));
    await screen.findByText('Nothing finished yet');
    fireEvent(window, new Event(PLAN_CHANGED));
    await screen.findByText('All done for today');
    fireEvent(window, new Event('focus'));
    await screen.findByText('Nothing finished yet');
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText(QUESTION.front);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'In progress' } });
    vi.setSystemTime(new Date('2027-01-02T08:00:00'));
    fireEvent(window, new Event(PLAN_CHANGED));
    fireEvent(window, new Event('focus'));
    fireEvent(document, new Event('visibilitychange'));
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(screen.getByRole('textbox').value).toBe('In progress');
  });

  it('keeps the summary on a same-day return and checks for cards the next day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T22:00:00'));
    load([QUESTION]);
    fetch.mockResolvedValueOnce(response({ dueOn: '2027-01-02' }))
      .mockResolvedValueOnce(response({ due: 1, cards: [QUESTION] }));
    await screen.findByText(QUESTION.front);
    press(' ');
    press('3');
    await screen.findByText('You reviewed 1 card.');
    fireEvent(window, new Event('focus'));
    fireEvent(document, new Event('visibilitychange'));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByText('You reviewed 1 card.')).toBeTruthy();

    vi.setSystemTime(new Date('2027-01-02T08:00:00'));
    fireEvent(window, new Event('focus'));
    await screen.findByText(QUESTION.front);
    expect(fetch.mock.calls[2][0]).toContain('today=2027-01-02');
  });

  it('refreshes at midnight even when the tab stays open', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T23:59:59'));
    fetch.mockResolvedValueOnce(response({ due: 0, cards: [], nextDue: '2027-01-02' }))
      .mockResolvedValueOnce(response({ due: 1, cards: [QUESTION] }));
    await act(async () => { render(<RecallView />); });
    expect(screen.getByText('All done for today')).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(screen.getByText(QUESTION.front)).toBeTruthy();
    expect(fetch.mock.calls[1][0]).toContain('today=2027-01-02');
  });

  it('offers a retry and distinguishes an empty plan from a future date', async () => {
    fetch.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response({ due: 0, cards: [], nextDue: null }))
      .mockResolvedValueOnce(response({ due: 0, cards: [], nextDue: '2027-01-04' }));
    const { unmount } = render(<RecallView />);
    expect(screen.getByRole('status').textContent).toContain('Loading recall');
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Nothing finished yet');
    unmount();
    render(<RecallView />);
    await screen.findByText('All done for today');
    expect(screen.getByText(/next card is due on/).textContent).toContain('2027');
  });

  it('keeps the answer visible, puts Again last, and uses the updated intervals on the retry', async () => {
    const open = load([TOPIC, QUESTION]);
    const changed = { ...TOPIC.intervals, easy: '4 days' };
    fetch.mockResolvedValueOnce(response({ reps: 0, lapses: 1, dueOn: '2027-01-02', intervals: changed }))
      .mockResolvedValueOnce(response({ dueOn: '2027-01-05' }))
      .mockResolvedValueOnce(response({ dueOn: '2027-01-06' }));
    await screen.findByText(TOPIC.front);
    expect(fetch.mock.calls[0][0]).toContain(`/cards/queue?today=${localToday()}&limit=20`);
    fireEvent.click(screen.getByRole('button', { name: 'Open topic' }));
    expect(open).toHaveBeenCalledWith('sets');
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'A group of things' } });
    press(' ', input);
    press('3');
    expect(screen.queryByText(TOPIC.back)).toBeNull();
    expect(screen.queryByText('Check my answer')).toBeNull();
    press(' ');
    expect(screen.getByText(TOPIC.back)).toBeTruthy();
    expect(screen.getByText('A group of things')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Good.*3 days/ })).toBeTruthy();
    press('1');
    await screen.findByText(QUESTION.front);
    expect(screen.getByRole('textbox').value).toBe('');
    expect(fetch.mock.calls[2][0]).toMatch(/cards\/first\/review$/);
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
      rating: 'again', today: localToday(), seen: { reps: 2, lapses: 0, dueOn: '2027-01-01' },
    });
    press(' ');
    press('3');
    await screen.findByText('Another try');
    expect(screen.queryByText(TOPIC.back)).toBeNull();
    press(' ');
    fireEvent.click(screen.getByRole('button', { name: /Easy.*4 days/ }));
    await screen.findByText('All done for today');
    expect(JSON.parse(fetch.mock.calls[4][1].body).seen).toEqual({ reps: 0, lapses: 1, dueOn: '2027-01-02' });
    expect(screen.getByText(/2 cards, with 1 extra review/)).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
  });

  it('uses the committed rating when a lost Easy is retried as Again', async () => {
    load([QUESTION]);
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          error: 'This card was already rated.',
          rating: 'easy',
          reps: 1,
          lapses: 0,
          dueOn: '2027-01-06',
          intervals: QUESTION.intervals,
        }),
      });
    await screen.findByText(QUESTION.front);
    press(' ');
    press('4');
    await screen.findByText("Can't reach StudyOS. Check that it is running, then try again.");
    press('1');
    await screen.findByText('All done for today');
    expect(screen.queryByText('Another try')).toBeNull();
    expect(JSON.parse(fetch.mock.calls[2][1].body).rating).toBe('again');
  });

  it('prevents shortcuts in a dialog and keeps a failed review available for retry', async () => {
    load([QUESTION], false, 2);
    fetch.mockResolvedValueOnce(response({ error: 'Please retry' }, false))
      .mockResolvedValueOnce(response({ dueOn: '2027-01-02' }))
      .mockResolvedValueOnce(response({ due: 1, cards: [QUESTION] }));
    await screen.findByText(QUESTION.front);
    const dialog = render(<div role="dialog" />);
    press(' ');
    dialog.unmount();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'None' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal answer' }));
    fireEvent.keyDown(window, { key: '4', repeat: true });
    fireEvent.keyDown(window, { key: '1', ctrlKey: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    press('2');
    await screen.findByText('Please retry');
    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.getByText('Zero')).toBeTruthy();
    press('4');
    await screen.findByText('1 more to recall today.');
    expect(JSON.parse(fetch.mock.calls[2][1].body).seen).toEqual(JSON.parse(fetch.mock.calls[1][1].body).seen);
    fireEvent.click(screen.getByText('Keep going'));
    await screen.findByText(QUESTION.front);
    expect(screen.getByText('0 of 1 done')).toBeTruthy();
    expect(screen.queryByText('Zero')).toBeNull();
  });

  it('lets the student finish once only repeats are left, without forcing another rating', async () => {
    load([QUESTION]);
    fetch.mockResolvedValueOnce(response({ dueOn: '2027-01-02' }));
    await screen.findByText(QUESTION.front);
    press(' ');
    press('1');
    await screen.findByText('Another try');
    expect(screen.queryByText('Zero')).toBeNull();
    fireEvent.click(screen.getByText('Finish for now'));
    await screen.findByText('You reviewed 1 card.');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('only sends a typed answer on request, lets the student retry, and renders feedback as text', async () => {
    load([TOPIC], true);
    fetch.mockResolvedValueOnce(response({ error: 'Model unavailable' }, false))
      .mockResolvedValueOnce(response({ verdict: 'partial', right: ['<b>Objects</b>'], missing: ['Distinct'], tip: 'Try an example.' }));
    await screen.findByText(TOPIC.front);
    expect(screen.queryByText('Check my answer')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Objects' } });
    press(' ');
    expect(fetch).toHaveBeenCalledTimes(2);
    fireEvent.click(await screen.findByText('Check my answer'));
    await screen.findByText('Model unavailable');
    expect(fetch.mock.calls[2][0]).toMatch(/topics\/sets\/check$/);
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ answer: 'Objects' });
    fireEvent.click(screen.getByText('Check my answer'));
    await screen.findByText('Partly there');
    expect(screen.getByText('<b>Objects</b>')).toBeTruthy();
    expect(screen.getByText('Distinct')).toBeTruthy();
    expect(screen.getByText('Try an example.')).toBeTruthy();
    expect(screen.getByText(/AI can be wrong/)).toBeTruthy();
  });

  it('does not wait for a late check or carry it to a question card', async () => {
    load([TOPIC, QUESTION], true);
    let finish;
    fetch.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(response({ dueOn: '2027-01-02' }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Something' } });
    fireEvent.click(await screen.findByText('Check my answer'));
    press('3');
    await screen.findByText(QUESTION.front);
    finish(response({ verdict: 'solid', right: [], missing: [], tip: 'Well done' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Zero' } });
    press(' ');
    await waitFor(() => expect(screen.queryByText('Well done')).toBeNull());
    expect(screen.queryByText('Check my answer')).toBeNull();
  });
});

it('keeps the Today shortcut mounted while checking the queue again on focus', async () => {
  let finish;
  fetch.mockResolvedValueOnce(response({ due: 8 }))
    .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  render(<RecallPrompt />);
  const prompt = await screen.findByRole('button');
  prompt.focus();
  fireEvent(window, new Event('focus'));
  expect(screen.getByRole('button')).toBe(prompt);
  expect(document.activeElement).toBe(prompt);
  finish(response({ due: 6 }));
  await screen.findByText('6 to recall');
  expect(document.activeElement).toBe(prompt);
});

it('shows the Today shortcut only for due cards and estimates half a minute each', async () => {
  fetch.mockResolvedValueOnce(response({ due: 8 })).mockResolvedValueOnce(response({ due: 0 }));
  const onOpen = vi.fn();
  render(<RecallPrompt onOpen={onOpen} />);
  fireEvent.click(await screen.findByRole('button', { name: /8 to recall · about 4 min/ }));
  expect(onOpen).toHaveBeenCalledTimes(1);
  fireEvent(window, new Event(PLAN_CHANGED));
  await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
});
