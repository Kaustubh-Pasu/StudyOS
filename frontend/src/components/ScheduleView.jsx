import { useState, useEffect } from 'react';
import { API_BASE } from '../lib/api';
import { localToday } from '../lib/today';
import RescheduleModal from './RescheduleModal';
import CalendarView from './CalendarView';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDate(dateStr) {
  return new Date(dateStr + 'T12:00:00');
}

function formatDate(dateStr) {
  const d = parseDate(dateStr);
  return `${DAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
}

function shiftDate(dateStr, delta) {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + delta);
  return toDateStr(d);
}

const DIFFICULTY_LABELS = ['', '●', '●●', '●●●', '●●●●', '●●●●●'];

export default function ScheduleView({ onAddCourse }) {
  const todayStr = toDateStr(new Date());
  const [schedule, setSchedule] = useState(null);
  const [viewDate, setViewDate] = useState(todayStr);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState('day'); // 'day' | 'calendar'

  function fetchSchedule() {
    setLoading(true);
    setError(null);
    fetch(`${API_BASE}/schedule`)
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load schedule.');
        return r.json();
      })
      .then((data) => setSchedule(data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchSchedule();
  }, []);

  async function markComplete(taskId) {
    setCompleting(taskId);
    try {
      const res = await fetch(`${API_BASE}/schedule/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: viewDate, taskId, today: localToday() }),
      });
      if (!res.ok) throw new Error('Failed to mark complete.');
      setSchedule((prev) => ({
        ...prev,
        [viewDate]: prev[viewDate].map((t) =>
          t.id === taskId ? { ...t, completed: true } : t,
        ),
      }));
    } catch {
      // non-fatal — task stays uncompleted
    } finally {
      setCompleting(null);
    }
  }

  function handleRescheduled() {
    fetchSchedule();
  }

  if (loading) {
    return (
      <div className="screen">
        <div className="schedule-header">
          <h1>My Schedule</h1>
        </div>
        <div className="skeleton-stack" aria-hidden="true">
          <div className="skeleton" style={{ height: '2.25rem', width: '260px' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <h1>My Schedule</h1>
        <p className="error">{error}</p>
      </div>
    );
  }

  const tasks = schedule?.[viewDate] ?? [];
  const isToday = viewDate === todayStr;
  const completedCount = tasks.filter((t) => t.completed).length;
  const allDone = tasks.length > 0 && completedCount === tasks.length;
  const pct = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;

  const scheduledDates = Object.keys(schedule || {}).sort();
  const hasPrev = scheduledDates.some((d) => d < viewDate);
  const hasNext = scheduledDates.some((d) => d > viewDate);

  function goToPrev() {
    const prev = [...scheduledDates].reverse().find((d) => d < viewDate);
    setViewDate(prev ?? shiftDate(viewDate, -1));
  }

  function goToNext() {
    const next = scheduledDates.find((d) => d > viewDate);
    setViewDate(next ?? shiftDate(viewDate, 1));
  }

  function handleCalendarSelect(dateStr) {
    setViewDate(dateStr);
    setViewMode('day');
  }

  return (
    <>
      <div className="screen">
        <div className="schedule-header">
          <h1>My Schedule</h1>
          <div className="schedule-header-actions">
            <div className="toggle" role="group" aria-label="Schedule view">
              <button
                className={viewMode === 'day' ? 'active' : ''}
                aria-pressed={viewMode === 'day'}
                onClick={() => setViewMode('day')}
              >
                Day
              </button>
              <button
                className={viewMode === 'calendar' ? 'active' : ''}
                aria-pressed={viewMode === 'calendar'}
                onClick={() => setViewMode('calendar')}
              >
                Calendar
              </button>
            </div>
            <button
              className="btn-secondary"
              onClick={() => setModalOpen(true)}
              aria-label="Open reschedule assistant"
            >
              Reschedule
            </button>
          </div>
        </div>

        {viewMode === 'calendar' && (
          <CalendarView
            schedule={schedule}
            onSelectDate={handleCalendarSelect}
            today={todayStr}
          />
        )}

        {viewMode === 'day' && (
          <>
            <div className="date-nav">
              <button
                className="date-nav-btn"
                onClick={goToPrev}
                aria-label="Previous day"
                disabled={!hasPrev && viewDate <= todayStr}
              >
                ‹
              </button>
              <span className="date-nav-label">
                {isToday && <span className="today-badge">Today · </span>}
                {formatDate(viewDate)}
              </span>
              <button
                className="date-nav-btn"
                onClick={goToNext}
                aria-label="Next day"
                disabled={
                  !hasNext &&
                  viewDate >= (scheduledDates[scheduledDates.length - 1] ?? viewDate)
                }
              >
                ›
              </button>
            </div>

            {tasks.length === 0 ? (
              scheduledDates.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state__icon" aria-hidden="true">📚</div>
                  <p className="empty-state__title">No study plan yet</p>
                  <p className="empty-state__body">
                    Add a course and generate a schedule to see your daily plan here.
                  </p>
                  <button className="btn-primary" onClick={onAddCourse}>
                    Add a course
                  </button>
                </div>
              ) : (
                <div className="empty-state empty-state--inline">
                  <div className="empty-state__icon" aria-hidden="true">🗓️</div>
                  <p className="empty-state__title">Nothing scheduled</p>
                  <p className="empty-state__body">No study tasks for this day.</p>
                </div>
              )
            ) : (
              <>
                <div className="progress-row">
                  <span className="progress-text">
                    {completedCount} / {tasks.length} complete
                  </span>
                  {allDone && <span className="all-done-badge">All done!</span>}
                </div>

                <div
                  className="progress-bar"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Day's progress"
                  style={{ marginBottom: '1rem' }}
                >
                  <div
                    className={`progress-bar__fill${allDone ? ' progress-bar__fill--done' : ''}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="task-list">
                  {tasks.map((task) => (
                    <div
                      key={task.id}
                      className={`task-card${task.completed ? ' task-card--done' : ''}`}
                    >
                      <div className="task-info">
                        <span className="task-name">{task.conceptName}</span>
                        <span className="task-meta">
                          {task.courseName}
                          <span
                            className="difficulty-dots"
                            title={`Difficulty ${task.difficulty}/5`}
                            aria-label={`Difficulty ${task.difficulty} out of 5`}
                          >
                            {DIFFICULTY_LABELS[task.difficulty] ?? task.difficulty}
                          </span>
                        </span>
                      </div>
                      {task.completed ? (
                        <span className="done-check" aria-label="Completed">
                          ✓
                        </span>
                      ) : (
                        <button
                          className="btn-complete"
                          onClick={() => markComplete(task.id)}
                          disabled={completing === task.id}
                          aria-label={`Mark "${task.conceptName}" complete`}
                        >
                          {completing === task.id ? '…' : 'Done'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>

      <RescheduleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onRescheduled={handleRescheduled}
      />
    </>
  );
}
