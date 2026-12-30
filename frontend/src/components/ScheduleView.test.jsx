// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ScheduleView from './ScheduleView';

const TODAY = '2026-07-06';
const task = (id, conceptName) => ({
  id, conceptName, courseId: 'cs', courseName: 'CS 101', difficulty: 3, minutes: 90, completed: false,
});
const PLAN = { [TODAY]: [task('t1', 'Recursion')], '2026-07-08': [task('t2', 'Trees')] };
const COURSES = [{ id: 'cs', name: 'CS 101', assessments: [{ type: 'exam', date: '2026-07-10', description: 'Midterm' }] }];

// `status` answers GET /schedule and `saveOk` a change of a task.
function stubApi({ status = 200, plan = PLAN, saveOk = true } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = new URL(url).pathname;
    if (path === '/courses') return { ok: true, status: 200, json: async () => COURSES };
    if (path === '/schedule') return { ok: status === 200, status, json: async () => plan };
    return { ok: saveOk, status: saveOk ? 200 : 500, json: async () => ({}) };
  }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('ScheduleView', () => {
  it('shows today first, and another day of the week when it is chosen', async () => {
    stubApi();
    render(<ScheduleView />);
    await screen.findByText('Recursion');
    click(/^Wednesday, July 8, 1 planned/);
    screen.getByText('Trees');
    expect(screen.queryByText('Recursion')).toBeNull();
    click('Back to today');
    screen.getByText('Recursion');
  });

  it('shows an exam on its day, also from the calendar', async () => {
    stubApi();
    render(<ScheduleView />);
    await screen.findByRole('button', { name: 'Friday, July 10, nothing planned, Midterm' });
    click('Calendar');
    click(/CS 101 Midterm/);
    expect(screen.getByText('Midterm').closest('li').textContent).toContain('CS 101');
    screen.getByText('Nothing scheduled');
  });

  it('invites to add a course when there is no plan', async () => {
    stubApi({ status: 404 });
    const onAddCourse = vi.fn();
    render(<ScheduleView onAddCourse={onAddCourse} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a course' }));
    expect(onAddCourse).toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when the plan cannot be loaded', async () => {
    stubApi({ status: 500, plan: {} });
    render(<ScheduleView />);
    expect((await screen.findByRole('alert')).textContent).toBe('Failed to load schedule.');
  });

  it('leaves a task unfinished when saving fails', async () => {
    stubApi({ saveOk: false });
    render(<ScheduleView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark "Recursion" complete' }));
    await screen.findByRole('alert');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mark "Recursion" complete' }).disabled).toBe(false)
    );
  });
});
