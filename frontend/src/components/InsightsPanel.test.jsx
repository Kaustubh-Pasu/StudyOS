// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { shiftDate } from '../lib/dashboard';
import { announcePlanChange } from '../lib/useSchedule';
import InsightsPanel from './InsightsPanel';

const TODAY = '2026-07-07';

function emptyProgress() {
  return {
    week: { seconds: 0, previousSeconds: 0, topics: 0, reviews: 0 },
    days: Array.from({ length: 182 }, (_, index) => ({
      date: shiftDate(TODAY, index - 181), seconds: 0, topics: 0, reviews: 0,
    })),
    courses: [],
    recall: {
      remembered: null,
      reviews: 0,
      due7: Array.from({ length: 7 }, (_, index) => ({ date: shiftDate(TODAY, index), count: 0 })),
    },
    pace: { ratio: null, topics: 0 },
    weakest: [],
    streak: { current: 0, best: 0 },
  };
}

function progress() {
  const data = emptyProgress();
  data.week = { seconds: 5400, previousSeconds: 7200, topics: 2, reviews: 4 };
  data.days.at(-1).seconds = 5400;
  data.days.at(-2).reviews = 4;
  data.days.at(-3).topics = 2;
  data.days.at(-8).seconds = 7200;
  data.streak = { current: 3, best: 12 };
  data.courses = [
    { courseId: 'bio', courseName: 'Biology', seconds: 9000, topicsDone: 3, topicsTotal: 5 },
    { courseId: 'art', courseName: 'Drawing', seconds: 3000, topicsDone: 1, topicsTotal: 1 },
  ];
  data.recall.remembered = 0.75;
  data.recall.reviews = 4;
  data.recall.due7[0].count = 2;
  data.recall.due7[1].count = 1;
  data.pace = { ratio: 1.25, topics: 3 };
  data.weakest = [{ courseId: 'bio', courseName: 'Biology', conceptId: 't1', conceptName: 'Cells', lapses: 1 }];
  return data;
}

function response(body, status = 200) {
  return { ok: status === 200, status, json: async () => body };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T00:15:00`));
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('InsightsPanel', () => {
  it('loads for the local date and explains how to start without making up percentages', async () => {
    fetch.mockResolvedValue(response(emptyProgress()));
    render(<InsightsPanel />);
    expect(screen.getByRole('status').textContent).toMatch(/Loading/);
    expect(fetch.mock.calls[0][0]).toMatch(/\/insights\?today=2026-07-07$/);
    await screen.findByText('No courses yet');
    expect(screen.getByText(/Use the focus timer/)).toBeTruthy();
    expect(screen.getByText(/mark your first day/)).toBeTruthy();
    expect(screen.getByText(/Review a card/)).toBeTruthy();
    expect(screen.getByText(/No cards due/)).toBeTruthy();
    expect(screen.getByText(/Choose “Again”/)).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('compares weeks, shows both streaks, splits time between courses and opens a missed topic', async () => {
    fetch.mockResolvedValue(response(progress()));
    const openTopic = vi.fn();
    render(<InsightsPanel onOpenTopic={openTopic} />);
    const week = within(await screen.findByRole('region', { name: 'This week' }));
    expect(week.getByText('1 h 30 min')).toBeTruthy();
    expect(week.getByText('2 h last week')).toBeTruthy();
    expect(week.getByText('3 days')).toBeTruthy();
    expect(week.getByText(/Best 12 days/)).toBeTruthy();
    const course = screen.getByRole('progressbar', { name: /Biology/ });
    expect(course.getAttribute('aria-valuenow')).toBe('75');
    expect(screen.getByText(/3 of 5 topics finished/)).toBeTruthy();
    expect(screen.getByText(/25% longer than planned/)).toBeTruthy();
    const topics = within(screen.getByRole('region', { name: 'Topics to look at again' }));
    fireEvent.click(topics.getByRole('button', { name: 'Open Cells in Biology. Missed 1 time.' }));
    expect(openTopic).toHaveBeenCalledWith('t1');
  });

  it('shows every date in the table and lets one Tab stop explore days and weeks', async () => {
    fetch.mockResolvedValue(response(progress()));
    render(<InsightsPanel />);
    const table = await screen.findByRole('table', { name: /Daily activity/ });
    expect(within(table).getAllByRole('row')).toHaveLength(183);
    expect(within(table).getByRole('row', { name: '2026-07-06 0 min 0 4' })).toBeTruthy();
    const map = screen.getByRole('group', { name: /Daily activity/ });
    const days = within(map).getAllByRole('button');
    expect(days.filter((day) => day.tabIndex === 0)).toEqual([days.at(-1)]);
    expect(screen.getByText('4 days in 26 weeks')).toBeTruthy();

    fireEvent.mouseEnter(days.at(-3));
    expect(screen.getByText(/Sun, Jul 5 · 0 min · 2 topics/)).toBeTruthy();
    fireEvent.mouseLeave(map);
    expect(screen.getByText(/Today, Jul 7 · 1 h 30 min/)).toBeTruthy();
    fireEvent.keyDown(days.at(-1), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(days.at(-2));
    expect(screen.getByText(/Mon, Jul 6 · 0 min · 0 topics · 4 reviews/)).toBeTruthy();
    fireEvent.keyDown(days.at(-2), { key: 'ArrowDown' });
    fireEvent.keyDown(days.at(-1), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(days.at(-8));
    expect(screen.getByText(/Tue, Jun 30 · 2 h/)).toBeTruthy();
    fireEvent.keyDown(days.at(-8), { key: 'Home' });
    fireEvent.keyDown(days[0], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(days[0]);
    fireEvent.keyDown(days[0], { key: 'End' });
    expect(document.activeElement).toBe(days.at(-1));
  });

  it('shows zero recall as a real result and gives each forecast bar a detail on hover or focus', async () => {
    const data = progress();
    data.recall.remembered = 0;
    fetch.mockResolvedValue(response(data));
    render(<InsightsPanel />);
    const recall = within(await screen.findByRole('region', { name: 'Recall' }));
    expect(recall.getByText('0%')).toBeTruthy();
    expect(recall.getByText('3 cards')).toBeTruthy();
    expect(recall.getByText(/Today, Jul 7 · 2 cards due/)).toBeTruthy();
    fireEvent.mouseEnter(recall.getByRole('button', { name: /Wed, Jul 8/ }));
    expect(recall.getByText('Wed, Jul 8 · 1 card due')).toBeTruthy();
    fireEvent.focus(recall.getByRole('button', { name: /Thu, Jul 9/ }));
    expect(recall.getByText('Thu, Jul 9 · 0 cards due')).toBeTruthy();
  });

  it('retries a failed load, then keeps the old results if a refresh fails', async () => {
    fetch.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response(progress()))
      .mockResolvedValueOnce(response({ error: 'Please try again later.' }, 500));
    render(<InsightsPanel />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Can.t reach StudyOS/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('75%');
    act(() => announcePlanChange());
    expect((await screen.findByRole('alert')).textContent).toMatch(/Please try again later/);
    expect(screen.getByText('75%')).toBeTruthy();
  });

  it('ignores a slower, earlier answer when a topic finishes', async () => {
    let resolve;
    fetch.mockReturnValueOnce(new Promise((done) => { resolve = done; }))
      .mockResolvedValueOnce(response(progress()));
    render(<InsightsPanel />);
    act(() => announcePlanChange());
    await screen.findByText('75%');
    await act(async () => resolve(response(emptyProgress())));
    expect(screen.getByText('75%')).toBeTruthy();
  });
});
