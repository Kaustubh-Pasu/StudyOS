import { useState } from 'react';
import { dateWithYear } from '../lib/dashboard';
import { useCourseStyle } from '../lib/courseColor';
import { formatTime } from '../lib/format';
import Icon from './Icon';

export default function TodoItem({ todo, today, courses, busy, onToggle, onSave, onRemove }) {
  const courseStyle = useCourseStyle();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(todo.title);
  const [dueOn, setDueOn] = useState(todo.dueOn ?? '');
  const [dueTime, setDueTime] = useState(todo.dueTime ?? '');
  const [courseId, setCourseId] = useState(todo.courseId ?? '');
  const done = Boolean(todo.doneOn);
  const overdue = !done && todo.dueOn && todo.dueOn < today;

  function startEdit() {
    setTitle(todo.title);
    setDueOn(todo.dueOn ?? '');
    setDueTime(todo.dueTime ?? '');
    setCourseId(todo.courseId ?? '');
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    const nextTitle = title.trim();
    if (!nextTitle) return;
    const fields = {
      title: nextTitle,
      dueOn: dueOn || null,
      dueTime: dueOn && dueTime ? dueTime : null,
      courseId: courseId || null,
    };
    // Only what the student changed, so nothing newer is replaced.
    const changes = Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => value !== (todo[key] ?? null)),
    );
    const saved = Object.keys(changes).length === 0 || await onSave(todo.id, changes);
    if (saved !== false) setEditing(false);
  }

  if (editing) {
    return (
      <li className="todo todo--edit" style={todo.courseId ? courseStyle(todo.courseId) : undefined}>
        <form onSubmit={save}>
          <fieldset className="todo-edit" disabled={busy}>
            <label>
              Title
              <input type="text" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={300} />
            </label>
            <div className="todo-edit__fields">
              <label>
                Day
                <input type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
              </label>
              <label>
                Time
                <input
                  type="time"
                  value={dueTime}
                  onChange={(event) => setDueTime(event.target.value)}
                  disabled={!dueOn}
                />
              </label>
              <label>
                Course
                <select value={courseId} onChange={(event) => setCourseId(event.target.value)}>
                  <option value="">No course</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>{course.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="todo-edit__actions">
              <button type="submit" className="btn-primary" disabled={busy || !title.trim()}>Save</button>
              <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </fieldset>
        </form>
      </li>
    );
  }

  return (
    <li
      className={`todo${done ? ' todo--done' : ''}${overdue ? ' todo--overdue' : ''}`}
      style={todo.courseId ? courseStyle(todo.courseId) : undefined}
    >
      <button
        type="button"
        className="todo__check"
        aria-label={done ? `Mark "${todo.title}" not done` : `Mark "${todo.title}" done`}
        disabled={busy}
        onClick={() => onToggle(todo.id, !done)}
      >
        <Icon name="check" />
      </button>
      <span className="todo__text">
        <button type="button" className="todo__title" aria-label={`Edit "${todo.title}"`} onClick={startEdit}>
          {todo.title}
        </button>
        <span className="todo__meta">
          {todo.dueTime && <span>{formatTime(todo.dueTime)}</span>}
          {todo.dueOn && todo.dueOn !== today && <span className="todo__due">{dateWithYear(todo.dueOn, today)}</span>}
          {todo.courseName && <span className="todo__course">{todo.courseName}</span>}
          {done && <span className="sr-only">Done</span>}
        </span>
      </span>
      <button
        type="button"
        className="icon-button"
        aria-label={`Delete "${todo.title}"`}
        disabled={busy}
        onClick={() => onRemove(todo.id)}
      >
        <Icon name="trash" />
      </button>
    </li>
  );
}
