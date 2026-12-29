import { useMemo, useState } from 'react';
import { dateWithYear, shiftDate } from '../lib/dashboard';
import { parseQuickAdd } from '../lib/quickAdd';
import Icon from './Icon';

function formatTime(dueTime) {
  const [hours, minutes] = dueTime.split(':').map(Number);
  const suffix = hours >= 12 ? 'pm' : 'am';
  const hour = hours % 12 || 12;
  return minutes ? `${hour}:${String(minutes).padStart(2, '0')} ${suffix}` : `${hour} ${suffix}`;
}

function describeDay(dueOn, today) {
  if (!dueOn) return null;
  if (dueOn === today) return 'today';
  if (dueOn === shiftDate(today, 1)) return 'tomorrow';
  return dateWithYear(dueOn, today);
}

// What the line understood, for the live hint under the field.
export function describeQuickAdd(parsed, { today, courses }) {
  const bits = [];
  const day = describeDay(parsed.dueOn, today);
  if (day) bits.push(day);
  if (parsed.dueTime) bits.push(formatTime(parsed.dueTime));
  const course = courses.find((entry) => entry.id === parsed.courseId);
  if (course) bits.push(course.name);
  return bits;
}

export default function TodoQuickAdd({ today, courses, onAdd, disabled }) {
  const [text, setText] = useState('');
  const parsed = useMemo(
    () => parseQuickAdd(text, { today, courses }),
    [text, today, courses]
  );
  const understood = text.trim() ? describeQuickAdd(parsed, { today, courses }) : [];

  async function submit(event) {
    event.preventDefault();
    if (!parsed.title.trim() || disabled) return;
    const saved = await onAdd({
      title: parsed.title,
      dueOn: parsed.dueOn,
      dueTime: parsed.dueTime,
      courseId: parsed.courseId,
    });
    if (saved !== false) setText('');
  }

  return (
    <form className="todo-add" onSubmit={submit}>
      <label className="sr-only" htmlFor="todo-quick-add">Add a to-do</label>
      <div className="todo-add__row">
        <input
          id="todo-quick-add"
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Add a to-do — try “essay fri 5pm #bio”"
          autoComplete="off"
          maxLength={400}
        />
        <button type="submit" className="btn-primary" disabled={disabled || !parsed.title.trim()}>
          <Icon name="plus" />
          Add
        </button>
      </div>
      {text.trim() && (
        <p className="todo-add__hint" aria-live="polite">
          {understood.length > 0
            ? <>Saves as <b>{parsed.title}</b> · {understood.join(' · ')}</>
            : <>Saves as <b>{parsed.title}</b></>}
        </p>
      )}
    </form>
  );
}

export { formatTime };
