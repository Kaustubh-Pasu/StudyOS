import { useState } from 'react';
import { buildCalendarCells, getCellState, isCellSelectable, formatDisplayDate } from '../lib/calendar';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function CalendarView({ schedule, onSelectDate, today }) {
  const todayDate = new Date(today + 'T12:00:00');
  const [year, setYear] = useState(todayDate.getFullYear());
  const [month, setMonth] = useState(todayDate.getMonth());

  function prevMonth() {
    if (month === 0) { setMonth(11); setYear((y) => y - 1); }
    else setMonth((m) => m - 1);
  }

  function nextMonth() {
    if (month === 11) { setMonth(0); setYear((y) => y + 1); }
    else setMonth((m) => m + 1);
  }

  const cells = buildCalendarCells(year, month);

  return (
    <div className="calendar">
      <div className="calendar-nav">
        <button className="date-nav-btn" onClick={prevMonth} aria-label="Previous month">
          ←
        </button>
        <span className="calendar-month-label">
          {MONTH_NAMES[month]} {year}
        </span>
        <button className="date-nav-btn" onClick={nextMonth} aria-label="Next month">
          →
        </button>
      </div>

      <div className="calendar-grid">
        {DAY_LABELS.map((d) => (
          <div key={d} className="calendar-day-label">
            {d}
          </div>
        ))}

        {cells.map((cell, i) => {
          if (cell === null) {
            return (
              <div
                key={`empty-${i}`}
                className="calendar-cell calendar-cell--empty"
                aria-hidden="true"
              />
            );
          }

          const { dateStr, day } = cell;
          const { hasWork, allDone, isToday, taskCount } = getCellState(dateStr, schedule, today);

          // Today is always selectable (even with no work) so it can route to the
          // Day view's empty-day state; other days are only selectable if they have work.
          const isSelectable = isCellSelectable({ hasWork, isToday });

          const cls = [
            'calendar-cell',
            isToday && 'calendar-cell--today',
            allDone && 'calendar-cell--done',
            hasWork && !allDone && 'calendar-cell--has-work',
          ]
            .filter(Boolean)
            .join(' ');

          const label = [
            formatDisplayDate(dateStr),
            isToday && 'today',
            hasWork
              ? `${taskCount} task${taskCount !== 1 ? 's' : ''}${allDone ? ', all complete' : ''}`
              : 'no tasks scheduled',
          ]
            .filter(Boolean)
            .join(', ');

          return (
            <button
              key={dateStr}
              className={cls}
              onClick={() => isSelectable && onSelectDate(dateStr)}
              aria-label={label}
              disabled={!isSelectable}
            >
              <span className="calendar-day-num">{day}</span>
              {hasWork && (
                <span className={`calendar-task-count${allDone ? ' calendar-task-count--done' : ''}`}>
                  {taskCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
