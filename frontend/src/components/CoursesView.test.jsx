// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import CoursesView from './CoursesView';

const COUNTS = { moduleCount: 2, conceptCount: 5, assessmentCount: 1 };
const COURSES = [
  { id: 'cs', name: 'CS 1', confirmedAt: '2026-07-02T18:05:00.000Z', ...COUNTS },
  { id: 'bio', name: 'BIO 110', ...COUNTS },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(onEdit = vi.fn(async () => {})) {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    json: async () => (url.includes('/courses') ? COURSES : {}),
  })));
  render(<CoursesView onAddCourse={() => {}} onEdit={onEdit} />);
  await screen.findByText('CS 1');
  return onEdit;
}

describe('opening a course', () => {
  it('offers Edit for a reviewed course and Finish review for the other', async () => {
    const onEdit = await open();
    expect(screen.getAllByText('Not reviewed yet')).toHaveLength(1);

    const edit = screen.getByRole('button', { name: 'Edit CS 1' });
    expect(edit.textContent).toBe('Edit');
    fireEvent.click(edit);
    expect(onEdit).toHaveBeenLastCalledWith('cs');
  });

  it('opens the review of an unreviewed course', async () => {
    const onEdit = await open();
    const finish = screen.getByRole('button', { name: 'Finish review of BIO 110' });
    expect(finish.textContent).toBe('Finish review');
    fireEvent.click(finish);
    expect(onEdit).toHaveBeenLastCalledWith('bio');
  });

  it('says so when the course is gone, and can be tried again', async () => {
    await open(vi.fn(async () => { throw new Error('Course not found.'); }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit CS 1' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Course not found.');
    expect(screen.getByRole('button', { name: 'Edit CS 1' }).disabled).toBe(false);
  });
});
