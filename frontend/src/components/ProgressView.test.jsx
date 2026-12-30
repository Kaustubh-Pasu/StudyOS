// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ProgressView from './ProgressView';
import { forgetGradeDrafts } from './GradeCard';

afterEach(() => {
  cleanup();
  forgetGradeDrafts();
  vi.unstubAllGlobals();
});

const GRADES = [
  {
    courseId: 'cs101',
    courseName: 'CS 101',
    target: 90,
    items: [
      { id: 'g1', name: 'Midterm', weight: 50, score: 48, maxScore: 50 },
      { id: 'g2', name: 'Final', weight: 50, score: null, maxScore: 100 },
    ],
    standing: { current: 96, gradedWeight: 50, totalWeight: 100, lowest: 48, highest: 98, needed: 84 },
  },
];

const INSIGHTS = {
  week: { seconds: 0, previousSeconds: 0, topics: 0, reviews: 0 },
  days: [],
  courses: [],
  recall: { reviews: 0, remembered: null, due7: [] },
  pace: { ratio: null, topics: 0 },
  weakest: [],
  streak: { current: 0, best: 0 },
};

function stubFetch({ saveFails = false } = {}) {
  const mock = vi.fn(async (url, options) => {
    const path = String(url);
    if (path.includes('/insights')) {
      return { ok: true, status: 200, json: async () => INSIGHTS };
    }
    if (path.endsWith('/grades')) {
      return { ok: true, status: 200, json: async () => GRADES };
    }
    if (options?.method === 'PUT' && path.includes('/grades/')) {
      if (saveFails) {
        return { ok: false, status: 500, json: async () => ({ error: 'Could not save.' }) };
      }
      const payload = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ ...GRADES[0], target: payload.target, items: payload.items }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

describe('ProgressView grades', () => {
  it('keeps unsaved scores when switching to Study time and back', async () => {
    stubFetch();
    render(<ProgressView />);
    fireEvent.click(screen.getByRole('button', { name: 'Grades' }));
    const finalScore = await screen.findByLabelText('Score for Final');
    fireEvent.change(finalScore, { target: { value: '90' } });

    fireEvent.click(screen.getByRole('button', { name: 'Study time' }));
    expect(screen.getByLabelText('Score for Final', { hidden: true }).closest('[hidden]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Grades' }));
    expect(screen.getByLabelText('Score for Final').value).toBe('90');
  });

  it('saves pending scores when leaving Progress, and keeps the draft if that save fails', async () => {
    const fetchMock = stubFetch({ saveFails: true });
    const { unmount } = render(<ProgressView />);
    fireEvent.click(screen.getByRole('button', { name: 'Grades' }));
    fireEvent.change(await screen.findByLabelText('Score for Final'), { target: { value: '90' } });
    unmount();

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([, opts]) => opts?.method === 'PUT')).toBe(true);
    });

    stubFetch({ saveFails: true });
    render(<ProgressView />);
    fireEvent.click(screen.getByRole('button', { name: 'Grades' }));
    expect((await screen.findByLabelText('Score for Final')).value).toBe('90');
  });
});
