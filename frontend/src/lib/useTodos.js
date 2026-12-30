import { useEffect, useRef, useState } from 'react';
import { requestJSON, sendJSON } from './api';
import { localToday, useToday } from './today';

const TODOS_CHANGED = 'studyos:todos-changed';

// Tells every open list of to-dos to load again.
export const announceTodosChange = () => window.dispatchEvent(new Event(TODOS_CHANGED));

export async function addTodo(todo) {
  const saved = await sendJSON('/todos', 'POST', { ...todo, today: localToday() }, 'Failed to add this. Try again.');
  announceTodosChange();
  return saved;
}

// Loads the student's to-dos, and adds, edits, finishes or removes one.
// `todos` is null until the first load. A later load keeps the last list on screen.
export function useTodos() {
  const today = useToday();
  const [todos, setTodos] = useState(null);
  const [error, setError] = useState(null);
  const request = useRef(null);

  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    try {
      const data = await requestJSON(
        `/todos?today=${localToday()}`,
        { signal },
        'Failed to load to-dos.'
      );
      if (!signal.aborted) {
        setTodos(Array.isArray(data) ? data : []);
        setError(null);
      }
    } catch (err) {
      if (!signal.aborted) setError(err.message);
    }
  }

  useEffect(() => {
    load();
    window.addEventListener(TODOS_CHANGED, load);
    return () => {
      window.removeEventListener(TODOS_CHANGED, load);
      request.current?.abort();
    };
  }, [today]);

  async function add(todo) {
    return addTodo(todo);
  }

  async function update(id, fields) {
    const saved = await sendJSON(
      `/todos/${id}`,
      'PATCH',
      { ...fields, today: localToday() },
      'Failed to save this. Try again.'
    );
    // Shown even if loading the list again fails.
    setTodos((list) => list?.map((todo) => (todo.id === id ? { ...todo, ...saved } : todo)) ?? list);
    announceTodosChange();
    return saved;
  }

  async function toggle(id, done) {
    return update(id, { done });
  }

  async function remove(id) {
    await requestJSON(`/todos/${id}`, { method: 'DELETE' }, 'Failed to delete this. Try again.');
    announceTodosChange();
  }

  async function restore(todo) {
    const saved = await sendJSON(
      `/todos/${todo.id}`,
      'PUT',
      {
        title: todo.title,
        dueOn: todo.dueOn,
        dueTime: todo.dueTime,
        courseId: todo.courseId,
        doneOn: todo.doneOn,
        createdAt: todo.createdAt,
        today: localToday(),
      },
      'Failed to restore this. Try again.'
    );
    announceTodosChange();
    return saved;
  }

  return { todos, error, reload: load, add, update, toggle, remove, restore };
}
