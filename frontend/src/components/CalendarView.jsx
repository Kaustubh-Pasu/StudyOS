import { useState } from 'react';
import {
  buildCalendarCells,
  formatDisplayDate,
  getCellState,
  isCellSelectable,
} from '../lib/calendar';
import { useCourseStyle } from '../lib/courseColor';
import { pluralize } from '../lib/format';
import Icon from './Icon';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHOWN_TOPICS = 3;
const SHOWN_TODOS = 2;

function describeCell(dateStr, { isToday, hasWork, allDone, taskCount }, assessments, todos) {
  const work = hasWork
    ? `${pluralize(taskCount, 'task')}${allDone ? ', all complete' : ''}`
    : 'no tasks scheduled';
  const names = assessments.map((a) => `${a.course} ${a.description || a.type || 'assessment'}`);
  const todoNames = todos.map((todo) => todo.title);
  const todoBit = todos.length > 0 ? pluralize(todos.length, 'to-do') : null;
  return [formatDisplayDate(dateStr), isToday && 'today', work, todoBit, ...names, ...todoNames]
    .filter(Boolean)
    .join(', ');
}

// A month of the plan. `exams` are the quizzes and exams by date, from assessmentsByDate.
// `todos` are the dated to-dos, from todosByDate.
export default function CalendarView({ schedule, exams, todos = new Map(), onSelectDate, today }) {
  const courseStyle = useCourseStyle();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState(Number(today.slice(5, 7)) - 1);

  function shiftMonth(step) {
    const shifted = new Date(year, month + step, 1);
    setYear(shifted.getFullYear());
    setMonth(shifted.getMonth());
  }

  function renderDay({ dateStr, day }) {
    const state = getCellState(dateStr, schedule, today);
    const tasks = schedule[dateStr] ?? [];
    const assessments = exams.get(dateStr) ?? [];
    const dayTodos = todos.get(dateStr) ?? [];
    const className = [
      'calendar-cell',
      state.isToday && 'calendar-cell--today',
      state.allDone && 'calendar-cell--done',
    ].filter(Boolean).join(' ');

    return (
      <button
        key={dateStr}
        type="button"
        className={className}
        onClick={() => onSelectDate(dateStr)}
        aria-label={describeCell(dateStr, state, assessments, dayTodos)}
        disabled={!isCellSelectable(state) && assessments.length === 0 && dayTodos.length === 0}
      >
        <span className="calendar-day-num">{day}</span>
        {assessments.map((a, i) => (
          <span key={i} className="calendar-exam" style={courseStyle(a.courseId)}>
            <Icon name="flag" /><span>{a.description || a.type || 'Assessment'}</span>
          </span>
        ))}
        <span className="calendar-topics">
          {tasks.slice(0, SHOWN_TOPICS).map((t) => (
            <span key={t.id} className={t.completed ? 'done' : ''} style={courseStyle(t.courseId)}>
              {t.conceptName}
            </span>
          ))}
          {tasks.length > SHOWN_TOPICS && <small>+{tasks.length - SHOWN_TOPICS} more</small>}
        </span>
        {dayTodos.length > 0 && (
          <span className="calendar-todos">
            {dayTodos.slice(0, SHOWN_TODOS).map((todo) => (
              <span
                key={todo.id}
                className={todo.doneOn ? 'done' : ''}
                style={todo.courseId ? courseStyle(todo.courseId) : undefined}
              >
                {todo.title}
              </span>
            ))}
            {dayTodos.length > SHOWN_TODOS && <small>+{dayTodos.length - SHOWN_TODOS} more</small>}
          </span>
        )}
      </button>
    );
  }

  return (
    <div className="calendar">
      <div className="calendar-nav">
        <button type="button" className="icon-button" onClick={() => shiftMonth(-1)} aria-label="Previous month">
          <Icon name="left" />
        </button>
        <h2>{MONTH_NAMES[month]} {year}</h2>
        <button type="button" className="icon-button" onClick={() => shiftMonth(1)} aria-label="Next month">
          <Icon name="right" />
        </button>
      </div>
      <div className="calendar-grid">
        {DAY_LABELS.map((d) => <div key={d} className="calendar-day-label">{d}</div>)}
        {buildCalendarCells(year, month).map((cell, i) =>
          cell === null
            ? <div key={`empty-${i}`} className="calendar-cell calendar-cell--empty" aria-hidden="true" />
            : renderDay(cell)
        )}
      </div>
    </div>
  );
}
