// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import GradesPanel from './GradesPanel';
import { forgetGradeDrafts } from './GradeCard';

afterEach(() => {
  cleanup();
  forgetGradeDrafts();
  vi.unstubAllGlobals();
});

function stubFetch(handler) {
  const mock = vi.fn(async (url, options) => {
    const result = await handler(url, options);
    return {
      ok: result.ok ?? true,
      status: result.status ?? 200,
      json: async () => result.body,
    };
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const SAMPLE_COURSES = [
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

describe('GradesPanel states', () => {
  it('shows an error with Try again when loading fails, then recovers', async () => {
    let fail = true;
    stubFetch(async () => {
      if (fail) return { ok: false, status: 500, body: { error: 'Database unavailable.' } };
      return { body: [] };
    });

    render(<GradesPanel />);
    expect((await screen.findByRole('alert')).textContent).toBe('Database unavailable.');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No courses yet')).toBeTruthy();
  });

  it('shows standing sentences and warns when weights do not add up to 100', async () => {
    stubFetch(async () => ({
      body: [
        ...SAMPLE_COURSES,
        {
          courseId: 'bio101',
          courseName: 'BIO 101',
          target: 90,
          items: [
            { id: 'b1', name: 'Lab', weight: 40, score: 30, maxScore: 40 },
            { id: 'b2', name: 'Exam', weight: 40, score: null, maxScore: 100 },
          ],
          standing: { current: 75, gradedWeight: 40, totalWeight: 80, lowest: 37.5, highest: 87.5, needed: 105 },
        },
      ],
    }));

    render(<GradesPanel />);
    expect(await screen.findByText("You need 84% on what's left to reach 90%.")).toBeTruthy();
    expect(screen.getByText(/Out of reach for 90%: the best possible is 87.5%/i)).toBeTruthy();
    expect(screen.getByText('Weights add up to 80%, not 100% (20% unallocated).')).toBeTruthy();
  });
});

describe('new courses and editing', () => {
  it('offers unique assessment rows from GET /courses/:id for a course with no items', async () => {
    stubFetch(async (url) => {
      if (url.endsWith('/grades')) {
        return {
          body: [
            {
              courseId: 'hist101',
              courseName: 'History 101',
              target: null,
              items: [],
              standing: { current: null, gradedWeight: 0, totalWeight: 0, lowest: null, highest: null, needed: null },
            },
          ],
        };
      }
      if (url.endsWith('/courses/hist101')) {
        return {
          body: {
            id: 'hist101',
            dates: [
              { id: 'D1', type: 'quiz', description: '' },
              { id: 'D2', type: 'quiz', description: '' },
              { id: 'D3', type: 'exam', description: 'Final exam' },
            ],
          },
        };
      }
      return { body: {} };
    });

    render(<GradesPanel />);
    expect(await screen.findByText('Quiz, Final exam')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add assessment rows' }));
    expect(screen.getByDisplayValue('Quiz')).toBeTruthy();
    expect(screen.getByDisplayValue('Final exam')).toBeTruthy();
    expect(screen.getAllByPlaceholderText('Assessment name')).toHaveLength(2);
  });

  it('shows the error when a course without grades cannot be loaded', async () => {
    stubFetch(async (url) => {
      if (url.endsWith('/grades')) {
        return {
          body: [
            {
              courseId: 'hist101',
              courseName: 'History 101',
              target: null,
              items: [],
              standing: { current: null, gradedWeight: 0, totalWeight: 0, lowest: null, highest: null, needed: null },
            },
          ],
        };
      }
      if (url.endsWith('/courses/hist101')) {
        return { ok: false, status: 500, body: { error: 'Could not load this course.' } };
      }
      return { body: {} };
    });

    render(<GradesPanel />);
    expect((await screen.findByRole('alert')).textContent).toBe('Could not load this course.');
  });

  it('saves edits and keeps typed values if saving fails', async () => {
    let shouldFail = true;
    const fetchMock = stubFetch(async (url, options) => {
      if (options?.method === 'PUT') {
        if (shouldFail) return { ok: false, status: 500, body: { error: 'Could not save.' } };
        const payload = JSON.parse(options.body);
        return {
          body: {
            ...SAMPLE_COURSES[0],
            target: payload.target,
            items: payload.items,
          },
        };
      }
      return { body: SAMPLE_COURSES };
    });

    render(<GradesPanel />);
    const finalScore = await screen.findByLabelText('Score for Final');
    fireEvent.change(finalScore, { target: { value: '90' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save.');
    // Unsaved input is kept so the student loses nothing.
    expect(screen.getByLabelText('Score for Final').value).toBe('90');

    shouldFail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    const putCall = fetchMock.mock.calls.find(([, opts]) => opts?.method === 'PUT');
    expect(JSON.parse(putCall[1].body).items[1].score).toBe(90);
  });

  it('supports trying What if scores without saving and restores saved values on exit', async () => {
    const fetchMock = stubFetch(async () => ({ body: SAMPLE_COURSES }));

    render(<GradesPanel />);
    await screen.findByText("You need 84% on what's left to reach 90%.");

    fireEvent.click(screen.getByRole('button', { name: 'What if' }));
    expect(screen.getByText('What-if mode')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Score for Final'), { target: { value: '80' } });
    // 96*0.5 + 80*0.5 = 88%
    expect(screen.getByText(/Final standing is 88%/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Exit what-if' }));
    expect(screen.getByLabelText('Score for Final').value).toBe('');
    expect(screen.getByText("You need 84% on what's left to reach 90%.")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, opts]) => opts?.method === 'PUT')).toBe(false);
  });
});
