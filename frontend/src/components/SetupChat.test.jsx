// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import SetupChat from './SetupChat';

const COURSE = { courseId: 'c1', name: 'CS 101' };
const COURSES = [{ id: 'c1', name: 'CS 101' }, { id: 'c2', name: 'BIO 110' }];
const QUESTION = { message: 'When can you study?', preferences: null };
const ANSWER = {
  message: 'All set.',
  preferences: { availableDays: ['Monday'], dailyHours: 2, courseModes: { c1: 'on-pace', c2: 'ahead' } },
};

function stubApi(...replies) {
  const fetchMock = vi.fn(async (url) => ({
    ok: true,
    json: async () => (url.endsWith('/chat') ? replies.shift() : {}),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => { window.HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SetupChat', () => {
  it('goes from a suggested reply to a plan', async () => {
    const fetchMock = stubApi(QUESTION, ANSWER);
    const onComplete = vi.fn();
    render(<SetupChat courseData={COURSE} courses={COURSES} onComplete={onComplete} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Weekdays, 2 hours a day' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Generate Schedule' }));

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    const sent = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(sent.messages.at(-1).content).toBe('Weekdays, 2 hours a day');
    expect(sent.course).toEqual({ id: 'c1', name: 'CS 101' });
    expect(fetchMock.mock.calls.at(-1)[0]).toMatch(/\/schedule\/generate$/);
  });

  it('names every course and its pace', async () => {
    stubApi(ANSWER);
    render(<SetupChat courseData={null} courses={COURSES} revisiting />);
    const pace = (name) => screen.getByText(name).closest('li').textContent;
    await screen.findByText('Setup Complete');
    expect(pace('CS 101:')).toBe('CS 101: On pace');
    expect(pace('BIO 110:')).toBe('BIO 110: Ahead');
  });
});
