// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import TodayTodos from './TodayTodos';

const TODAY = '2026-07-06';
const COURSES = [{ id: 'bio', name: 'BIO 110' }];

const todo = (overrides) => ({
  id: 't1', title: 'Essay', dueOn: TODAY, dueTime: null, courseId: 'bio', courseName: 'BIO 110',
  doneOn: null, createdAt: '2026-07-01T12:00:00.000Z', ...overrides,
});

function stubApi({ todos = [], status = 200, saveOk = true } = {}) {
  let list = todos;
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (path === '/courses') return { ok: true, status: 200, json: async () => COURSES };
    if (path === '/todos' && (!options.method || options.method === 'GET')) {
      return { ok: status === 200, status, json: async () => (status === 200 ? list : { error: 'Failed to load to-dos.' }) };
    }
    if (!saveOk) return { ok: false, status: 500, json: async () => ({ error: 'Could not save.' }) };
    if (path === '/todos' && options.method === 'POST') {
      const body = JSON.parse(options.body);
      const created = todo({ id: 'new', title: body.title, dueOn: body.dueOn, dueTime: body.dueTime, courseId: body.courseId, courseName: body.courseId ? 'BIO 110' : null });
      list = [...list, created];
      return { ok: true, status: 201, json: async () => created };
    }
    if (path.startsWith('/todos/') && options.method === 'PUT') {
      const id = path.split('/').pop();
      const body = JSON.parse(options.body);
      const restored = todo({
        id, title: body.title, dueOn: body.dueOn, dueTime: body.dueTime, courseId: body.courseId,
        courseName: body.courseId ? 'BIO 110' : null, doneOn: body.doneOn ?? null, createdAt: body.createdAt,
      });
      list = [...list.filter((item) => item.id !== id), restored];
      return { ok: true, status: 200, json: async () => restored };
    }
    if (options.method === 'PATCH') {
      const id = path.split('/').pop();
      const body = JSON.parse(options.body);
      list = list.map((item) => (item.id === id ? { ...item, ...body, doneOn: body.done === true ? TODAY : body.done === false ? null : item.doneOn, title: body.title ?? item.title } : item));
      return { ok: true, status: 200, json: async () => list.find((item) => item.id === id) };
    }
    if (options.method === 'DELETE') {
      const id = path.split('/').pop();
      list = list.filter((item) => item.id !== id);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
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

describe('TodayTodos', () => {
  it('shows overdue, today, undated and the next few days', async () => {
    stubApi({
      todos: [
        todo({ id: 'o', title: 'Late lab', dueOn: '2026-07-04' }),
        todo({ id: 'd', title: 'Essay', dueOn: TODAY }),
        todo({ id: 'u', title: 'Buy pens', dueOn: null, courseId: null, courseName: null }),
        todo({ id: 'n', title: 'Quiz review', dueOn: '2026-07-08' }),
        todo({ id: 'far', title: 'Far away', dueOn: '2026-07-20' }),
      ],
    });
    render(<TodayTodos />);
    await screen.findByText('Late lab');
    screen.getByText('Essay');
    screen.getByText('Buy pens');
    screen.getByText('Quiz review');
    expect(screen.queryByText('Far away')).toBeNull();
    screen.getByRole('heading', { name: 'Overdue' });
    screen.getByRole('heading', { name: 'Today' });
  });

  it('shows what the quick-add line understood, then saves it', async () => {
    stubApi();
    render(<TodayTodos />);
    const field = await screen.findByLabelText('Add a to-do');
    fireEvent.change(field, { target: { value: 'notes fri 5pm #bio' } });
    expect(screen.getByText(/Friday|Jul 10|5:00|BIO 110/i).textContent).toMatch(/BIO 110/);
    fireEvent.submit(field.closest('form'));
    await screen.findByText('notes');
  });

  it('marks a to-do done and offers undo', async () => {
    stubApi({ todos: [todo()] });
    render(<TodayTodos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark "Essay" done' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByRole('button', { name: 'Mark "Essay" done' });
  });

  it('edits a title in place', async () => {
    stubApi({ todos: [todo()] });
    render(<TodayTodos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit "Essay"' }));
    const input = screen.getByLabelText('Title');
    fireEvent.change(input, { target: { value: 'Essay draft' } });
    fireEvent.submit(input.closest('form'));
    await screen.findByText('Essay draft');
  });

  it('says so when the list cannot be loaded, and when a save fails', async () => {
    stubApi({ status: 500 });
    render(<TodayTodos />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/to-do/i);
    cleanup();

    stubApi({ todos: [todo()], saveOk: false });
    render(<TodayTodos />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark "Essay" done' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Could not save.'));
    screen.getByRole('button', { name: 'Mark "Essay" done' });
  });

  it('invites the student to add the first to-do', async () => {
    stubApi({ todos: [] });
    render(<TodayTodos />);
    await screen.findByText('Nothing on the list');
  });
});

it('sends only what an edit changed', async () => {
  stubApi({ todos: [todo({ dueTime: '12:00' })] });
  render(<TodayTodos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit "Essay"' }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Long essay' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit "Long essay"' });
  const [, options] = fetch.mock.calls.find(([, sent]) => sent?.method === 'PATCH');
  expect(JSON.parse(options.body)).toEqual({ title: 'Long essay', today: TODAY });
});

it('brings back a deleted to-do, still done when it was', async () => {
  stubApi({ todos: [todo({ doneOn: '2026-07-04' })] });
  render(<TodayTodos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete "Essay"', hidden: true }));
  await screen.findByText('Deleted “Essay”.');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await screen.findByRole('button', { name: 'Mark "Essay" not done', hidden: true });
  const restore = fetch.mock.calls.find(([, sent]) => sent?.method === 'PUT');
  expect(restore[0]).toMatch(/\/todos\/t1$/);
  expect(JSON.parse(restore[1].body)).toMatchObject({
    title: 'Essay', dueOn: TODAY, courseId: 'bio', doneOn: '2026-07-04', createdAt: '2026-07-01T12:00:00.000Z',
  });
  expect(fetch.mock.calls.some(([, sent]) => sent?.method === 'POST')).toBe(false);
  expect(fetch.mock.calls.some(([, sent]) => sent?.method === 'PATCH')).toBe(false);
});

it('retries undo of a completed to-do without creating a second copy', async () => {
  stubApi({ todos: [todo({ doneOn: '2026-07-04' })] });
  const serve = fetch.getMockImplementation();
  let restores = 0;
  fetch.mockImplementation(async (url, options = {}) => {
    if (options.method === 'PUT') {
      restores += 1;
      if (restores === 1) return { ok: false, status: 500, json: async () => ({ error: 'Could not save.' }) };
    }
    return serve(url, options);
  });
  render(<TodayTodos />);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete "Essay"', hidden: true }));
  await screen.findByText('Deleted “Essay”.');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Could not save.'));
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await screen.findByRole('button', { name: 'Mark "Essay" not done', hidden: true });
  expect(screen.queryByRole('button', { name: 'Mark "Essay" done' })).toBeNull();
  expect(restores).toBe(2);
});
