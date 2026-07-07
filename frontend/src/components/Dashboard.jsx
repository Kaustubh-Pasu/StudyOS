import { useState, useEffect } from 'react';
import { API_BASE } from '../lib/api';
import RescheduleModal from './RescheduleModal';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DIFFICULTY_LABELS = ['', '●', '●●', '●●●', '●●●●', '●●●●●'];

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function greeting(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// The Today home: greeting + today's plan. Stat tiles, per-course progress, and
// upcoming assessments arrive in Phase 3.
export default function Dashboard({ onAddCourse }) {
  const today = new Date();
  const todayStr = toDateStr(today);
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);

  function fetchSchedule(signal) {
    setLoading(true);
    setError(null);
    fetch(`${API_BASE}/schedule`, { signal })
      .then((r) => {
        if (r.status === 404) return {}; // no schedule yet — show the empty state
        if (!r.ok) throw new Error('Failed to load schedule.');
        return r.json();
      })
      .then((data) => setSchedule(data))
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!signal?.aborted) setLoading(false);
      });
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchSchedule(controller.signal);
    return () => controller.abort();
  }, []);

  async function markComplete(taskId) {
    setCompleting(taskId);
    try {
      const res = await fetch(`${API_BASE}/schedule/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: todayStr, taskId }),
      });
      if (!res.ok) throw new Error('Failed to mark complete.');
      setSchedule((prev) => ({
        ...prev,
        [todayStr]: (prev[todayStr] ?? []).map((t) => (t.id === taskId ? { ...t, completed: true } : t)),
      }));
    } catch {
      // non-fatal — task stays uncompleted
    } finally {
      setCompleting(null);
    }
  }

  const tasks = schedule?.[todayStr] ?? [];
  const done = tasks.filter((t) => t.completed).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const hasAnySchedule = schedule && Object.keys(schedule).length > 0;

  return (
    <div className="dashboard">
      <header className="dashboard__header">
        <div>
          <h1 className="dashboard__greeting">{greeting(today.getHours())}</h1>
          <p className="dashboard__date">
            {DAY_NAMES[today.getDay()]}, {MONTH_NAMES[today.getMonth()]} {today.getDate()}
          </p>
        </div>
        {hasAnySchedule && (
          <button className="btn-secondary" onClick={() => setModalOpen(true)}>
            Reschedule
          </button>
        )}
      </header>

      {loading ? (
        <div className="dashboard__loading">
          <div className="skeleton" style={{ height: '3.5rem' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
        </div>
      ) : error ? (
        <p className="error" role="alert">{error}</p>
      ) : !hasAnySchedule ? (
        <div className="empty-state">
          <div className="empty-state__icon" aria-hidden="true">📚</div>
          <p className="empty-state__title">No study plan yet</p>
          <p className="empty-state__body">
            Add a course and generate a schedule to see your daily plan here.
          </p>
          <button className="btn-primary" onClick={onAddCourse}>Add a course</button>
        </div>
      ) : (
        <section className="dash-section">
          <div className="section-header">
            <span className="eyebrow">Today&rsquo;s plan</span>
            {tasks.length > 0 && (
              <span className="section-header__meta">{done} / {tasks.length} complete</span>
            )}
          </div>

          {tasks.length === 0 ? (
            <div className="empty-state empty-state--inline">
              <div className="empty-state__icon" aria-hidden="true">✓</div>
              <p className="empty-state__title">Nothing scheduled today</p>
              <p className="empty-state__body">Enjoy the breather — you&rsquo;re all caught up.</p>
            </div>
          ) : (
            <>
              <div
                className="progress-bar"
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Today's progress"
              >
                <div
                  className={`progress-bar__fill${done === tasks.length ? ' progress-bar__fill--done' : ''}`}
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
                      <span className="done-check" aria-label="Completed">✓</span>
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
        </section>
      )}

      <RescheduleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onRescheduled={fetchSchedule}
      />
    </div>
  );
}
