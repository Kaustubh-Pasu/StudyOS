// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { addTodo, announceTodosChange, useTodos } from './useTodos';

const TODAY = '2026-07-06';
const TODO = {
  id: 't1', title: 'Essay', dueOn: TODAY, dueTime: null, courseId: null, courseName: null,
  doneOn: null, createdAt: '2026-07-01T12:00:00.000Z',
};

function stubApi({ list = [TODO], fail } = {}) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = new URL(url, 'http://localhost').pathname;
    if (fail && (fail === path || fail === options.method)) {
      return { ok: false, status: 500, json: async () => ({ error: 'Nope.' }) };
    }
    if (path === '/todos' && (!options.method || options.method === 'GET')) {
      return { ok: true, status: 200, json: async () => list };
    }
    if (path === '/todos' && options.method === 'POST') {
      const body = JSON.parse(options.body);
      return { ok: true, status: 201, json: async () => ({ ...TODO, id: 't2', title: body.title }) };
    }
    if (path.startsWith('/todos/') && options.method === 'PATCH') {
      const body = JSON.parse(options.body);
      return {
        ok: true, status: 200,
        json: async () => ({ ...TODO, ...body, doneOn: body.done ? TODAY : TODO.doneOn, title: body.title ?? TODO.title }),
      };
    }
    if (path.startsWith('/todos/') && options.method === 'DELETE') {
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useTodos', () => {
  it('loads the list for today', async () => {
    const fetchMock = stubApi();
    const { result } = renderHook(() => useTodos());
    await waitFor(() => expect(result.current.todos).toEqual([TODO]));
    expect(fetchMock.mock.calls[0][0]).toContain(`/todos?today=${TODAY}`);
    expect(result.current.error).toBeNull();
  });

  it('keeps the last list when a later load fails', async () => {
    stubApi();
    const { result } = renderHook(() => useTodos());
    await waitFor(() => expect(result.current.todos).toEqual([TODO]));

    stubApi({ fail: '/todos' });
    await act(async () => { announceTodosChange(); });
    await waitFor(() => expect(result.current.error).toBe('Nope.'));
    expect(result.current.todos).toEqual([TODO]);
  });

  it('adds, updates, toggles and removes', async () => {
    const fetchMock = stubApi();
    const { result } = renderHook(() => useTodos());
    await waitFor(() => expect(result.current.todos).toHaveLength(1));

    await act(async () => { await result.current.add({ title: 'Lab', dueOn: TODAY, dueTime: null, courseId: null }); });
    expect(JSON.parse(fetchMock.mock.calls.find(([, o]) => o?.method === 'POST')[1].body)).toMatchObject({
      title: 'Lab', today: TODAY,
    });

    await act(async () => { await result.current.update('t1', { title: 'Essay draft' }); });
    await act(async () => { await result.current.toggle('t1', true); });
    expect(JSON.parse(fetchMock.mock.calls.filter(([, o]) => o?.method === 'PATCH').at(-1)[1].body)).toEqual({
      done: true, today: TODAY,
    });
    await act(async () => { await result.current.remove('t1'); });
    expect(fetchMock.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(true);
  });
});

describe('addTodo', () => {
  it('saves a to-do and tells open lists to reload', async () => {
    const fetchMock = stubApi();
    const heard = vi.fn();
    window.addEventListener('studyos:todos-changed', heard);
    const saved = await addTodo({ title: 'From the palette', dueOn: null, dueTime: null, courseId: null });
    expect(saved.title).toBe('From the palette');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).today).toBe(TODAY);
    expect(heard).toHaveBeenCalled();
    window.removeEventListener('studyos:todos-changed', heard);
  });
});
