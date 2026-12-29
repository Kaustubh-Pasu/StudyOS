// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { localToday } from '../lib/today';
import RecallView from './RecallView';
import RecallPrompt from './RecallPrompt';

const TOPIC = {
  id: 'first', kind: 'topic', courseId: 'math', courseName: 'Math', conceptId: 'sets', conceptName: 'Sets',
  front: 'Explain "Sets" from memory.', back: 'A collection of distinct objects.',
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
  vi.unstubAllGlobals();
});

describe('Recall', () => {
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
    fetch.mockResolvedValueOnce(response({ dueOn: '2027-01-02', intervals: changed }))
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
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ rating: 'again', today: localToday() });
    press(' ');
    press('3');
    await screen.findByText('Another try');
    expect(screen.queryByText(TOPIC.back)).toBeNull();
    press(' ');
    fireEvent.click(screen.getByRole('button', { name: /Easy.*4 days/ }));
    await screen.findByText('All done for today');
    expect(screen.getByText(/2 cards, with 1 extra review/)).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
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
    fireEvent.click(screen.getByText('Keep going'));
    await screen.findByText(QUESTION.front);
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

it('shows the Today shortcut only for due cards and estimates half a minute each', async () => {
  fetch.mockResolvedValueOnce(response({ due: 8 })).mockResolvedValueOnce(response({ due: 0 }));
  const onOpen = vi.fn();
  render(<RecallPrompt onOpen={onOpen} />);
  fireEvent.click(await screen.findByRole('button', { name: /8 to recall · about 4 min/ }));
  expect(onOpen).toHaveBeenCalledTimes(1);
  fireEvent(window, new Event('studyos:plan-changed'));
  await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
});
