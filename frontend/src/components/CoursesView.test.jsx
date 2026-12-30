// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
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

async function open(onEdit = vi.fn(async () => {}), courses = COURSES) {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok: true,
    json: async () => (url.includes('/courses') ? courses : {}),
  })));
  render(<CoursesView onAddCourse={() => {}} onEdit={onEdit} />);
  await screen.findByText(courses[0].name);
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

describe('the sample semester', () => {
  const SAMPLE = { id: 'sample-cs-2114', name: 'Sample CS', ...COUNTS };

  it('can be removed, which keeps the courses of the student', async () => {
    await open(undefined, [SAMPLE, COURSES[0]]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the sample' }));

    const deleted = () => fetch.mock.calls.filter(([, options]) => options?.method === 'DELETE').map(([url]) => url);
    await waitFor(() => expect(deleted()).toHaveLength(1));
    expect(deleted()[0]).toContain('/courses/sample-cs-2114?today=');
  });

  it('takes its study hours along when there are no other courses', async () => {
    await open(undefined, [SAMPLE]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the sample' }));

    const imports = () => fetch.mock.calls.filter(([url]) => url.endsWith('/data/import'));
    await waitFor(() => expect(imports()).toHaveLength(1));
    const { mode, file } = JSON.parse(imports()[0][1].body);
    expect(mode).toBe('replace');
    expect(file).toEqual({ app: 'studyos', formatVersion: 1, courses: [] });
  });

  it('is not mentioned otherwise', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Remove the sample' })).toBeNull();
  });

  it('is not offered for a real course whose id only starts with sample-', async () => {
    await open(undefined, [{ id: 'sample-biology-lxk2a1', name: 'Sample Biology', ...COUNTS }]);
    expect(screen.queryByRole('button', { name: 'Remove the sample' })).toBeNull();
  });
});
