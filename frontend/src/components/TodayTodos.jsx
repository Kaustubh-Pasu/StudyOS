import { useEffect, useState } from 'react';
import { requestJSON } from '../lib/api';
import { shiftDate, weekdayLong } from '../lib/dashboard';
import { localToday } from '../lib/today';
import { useTodos } from '../lib/useTodos';
import EmptyState from './EmptyState';
import TodoList from './TodoList';
import TodoQuickAdd from './TodoQuickAdd';

const NEXT_DAYS = 3;

function openOn(todos, date) {
  return todos.filter((todo) => !todo.doneOn && todo.dueOn === date);
}

export default function TodayTodos() {
  const today = localToday();
  const { todos, error, add, update, toggle, remove } = useTodos();
  const [courses, setCourses] = useState([]);
  const [actionError, setActionError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [undo, setUndo] = useState(null); // { message, run }, for the last to-do finished or deleted

  useEffect(() => {
    const controller = new AbortController();
    requestJSON(`/courses?today=${today}`, { signal: controller.signal }, 'Failed to load courses.')
      .then((data) => setCourses(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, [today]);

  async function run(id, work) {
    setBusyId(id);
    setActionError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setActionError(err.message);
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdd(todo) {
    return run('new', () => add(todo));
  }

  async function handleToggle(id, done) {
    const current = todos.find((todo) => todo.id === id);
    const ok = await run(id, () => toggle(id, done));
    if (ok) setUndo(done ? { message: `Finished “${current.title}”.`, run: () => toggle(id, false) } : null);
    return ok;
  }

  // Deleting asks nothing, because it can be taken back.
  async function handleRemove(id) {
    const { title, dueOn, dueTime, courseId, doneOn } = todos.find((todo) => todo.id === id);
    async function restore() {
      const restored = await add({ title, dueOn, dueTime, courseId });
      if (doneOn) await toggle(restored.id, true);
    }
    const ok = await run(id, () => remove(id));
    if (ok) setUndo({ message: `Deleted “${title}”.`, run: restore });
    return ok;
  }

  async function handleUndo() {
    if (await run('undo', undo.run)) setUndo(null);
  }

  const list = todos ?? [];
  const overdue = list.filter((todo) => !todo.doneOn && todo.dueOn && todo.dueOn < today);
  const dueToday = openOn(list, today);
  const undated = list.filter((todo) => !todo.doneOn && !todo.dueOn);
  const upcoming = Array.from({ length: NEXT_DAYS }, (_, i) => {
    const date = shiftDate(today, i + 1);
    return { date, todos: openOn(list, date) };
  }).filter((group) => group.todos.length > 0);
  const done = list.filter((todo) => todo.doneOn);
  const visible = overdue.length + dueToday.length + undated.length + upcoming.length + done.length;

  const shared = {
    today,
    courses,
    busyId,
    onToggle: handleToggle,
    onSave: (id, fields) => run(id, () => update(id, fields)),
    onRemove: handleRemove,
  };

  return (
    <section className="todos" aria-labelledby="todos-title">
      <div className="section-header">
        <h2 id="todos-title">To-dos</h2>
      </div>
      <TodoQuickAdd today={today} courses={courses} onAdd={handleAdd} disabled={busyId === 'new'} />
      {(error || actionError) && <p className="error" role="alert">{actionError || error}</p>}
      {undo && (
        <p className="notice todo-undo">
          <span className="notice__text" role="status">{undo.message}</span>
          <button type="button" className="btn-secondary" disabled={busyId === 'undo'} onClick={handleUndo}>Undo</button>
        </p>
      )}
      {todos === null && !error && (
        <div className="skeleton-stack" aria-hidden="true">
          <div className="skeleton" style={{ height: '3.5rem' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
        </div>
      )}
      {todos && visible === 0 && !error && (
        <EmptyState
          inline
          icon="check"
          title="Nothing on the list"
          body="Add homework, errands or anything else that is not a study topic."
        />
      )}
      {overdue.length > 0 && (
        <div className="todo-group">
          <h3>Overdue</h3>
          <TodoList todos={overdue} {...shared} />
        </div>
      )}
      {dueToday.length > 0 && (
        <div className="todo-group">
          <h3>Today</h3>
          <TodoList todos={dueToday} {...shared} />
        </div>
      )}
      {undated.length > 0 && (
        <div className="todo-group">
          <h3>No date</h3>
          <TodoList todos={undated} {...shared} />
        </div>
      )}
      {upcoming.map(({ date, todos: dayTodos }) => (
        <div className="todo-group" key={date}>
          <h3>{date === shiftDate(today, 1) ? 'Tomorrow' : weekdayLong(date)}</h3>
          <TodoList todos={dayTodos} {...shared} />
        </div>
      ))}
      {done.length > 0 && (
        <details className="todo-done">
          <summary>{done.length} done this week</summary>
          <TodoList todos={done} {...shared} />
        </details>
      )}
    </section>
  );
}
