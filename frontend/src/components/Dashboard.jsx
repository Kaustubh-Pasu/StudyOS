import { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../lib/api';
import {
  upcomingAssessments,
  computeStreak,
  perCourseProgress,
  dayLabel,
  shortDate,
} from '../lib/dashboard';
import { localToday } from '../lib/today';
import RescheduleModal from './RescheduleModal';
import PlanWarning from './PlanWarning';
import ProgressRing from './ProgressRing';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DIFFICULTY_LABELS = ['', '●', '●●', '●●●', '●●●●', '●●●●●'];

function greeting(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// The Today home: greeting, stat tiles, today's plan, upcoming assessments, and
// per-course progress. needsSetup: no study days and hours are saved.
export default function Dashboard({ onAddCourse, needsSetup = false, onSetup }) {
  const today = new Date();
  const todayStr = localToday();
  const [schedule, setSchedule] = useState(null);
  const [courses, setCourses] = useState([]);
  const [warnings, setWarnings] = useState(null);
  const warningsRequest = useRef(null);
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

  // Only the latest warnings request may update the banner: starting one aborts
  // the previous. A failure is silent and keeps whatever the banner showed.
  function fetchWarnings() {
    warningsRequest.current?.abort();
    const controller = new AbortController();
    warningsRequest.current = controller;
    fetch(`${API_BASE}/schedule/warnings?today=${localToday()}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load warnings.');
        return r.json();
      })
      .then((data) => {
        if (!controller.signal.aborted) setWarnings(data);
      })
      .catch(() => {});
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchSchedule(controller.signal);
    fetchWarnings();
    return () => {
      controller.abort();
      warningsRequest.current?.abort();
    };
  }, []);

  // Course summaries (incl. nextAssessment) feed the stat row, upcoming
  // assessments, and per-course progress — fetched independently of the
  // schedule so a slow/failed courses request never blocks the plan itself.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/courses?today=${todayStr}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setCourses(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function markComplete(taskId) {
    setCompleting(taskId);
    try {
      const res = await fetch(`${API_BASE}/schedule/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: todayStr, taskId, today: localToday() }),
      });
      if (!res.ok) throw new Error('Failed to mark complete.');
      setSchedule((prev) => ({
        ...prev,
        [todayStr]: (prev[todayStr] ?? []).map((t) => (t.id === taskId ? { ...t, completed: true } : t)),
      }));
      fetchWarnings();
    } catch {
      // non-fatal — task stays uncompleted
    } finally {
      setCompleting(null);
    }
  }

  function handleRescheduled() {
    fetchSchedule();
    fetchWarnings();
  }

  const tasks = schedule?.[todayStr] ?? [];
  const done = tasks.filter((t) => t.completed).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const hasAnySchedule = schedule && Object.keys(schedule).length > 0;

  // Derived dashboard data — guarded against `schedule` still being null
  // (pre-fetch) so these are safe to compute unconditionally on every render.
  const streak = computeStreak(schedule || {}, todayStr);
  const activeCourses = courses.length;
  const assessments = upcomingAssessments(courses, todayStr);
  const nextA = assessments[0] || null;
  const upcomingDays = Object.keys(schedule || {})
    .filter((d) => d > todayStr)
    .sort()
    .slice(0, 7)
    .map((d) => ({ date: d, count: schedule?.[d]?.length ?? 0 }));
  const courseProgress = perCourseProgress(schedule || {}, courses);

  const setupPrompt = needsSetup && courses.length > 0 && (
    <div className="card settings-row">
      <div className="settings-row-text">
        <p className="settings-row-title">Finish setting up</p>
        <p className="settings-row-desc">
          Choose your study days and hours so StudyOS can plan your courses.
        </p>
      </div>
      <button className="btn-primary" onClick={onSetup}>Finish setup</button>
    </div>
  );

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

      <PlanWarning warnings={warnings} onReschedule={() => setModalOpen(true)} />

      {loading ? (
        <div className="dashboard__loading">
          <div className="skeleton" style={{ height: '3.5rem' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
          <div className="skeleton" style={{ height: '3.5rem' }} />
        </div>
      ) : error ? (
        <p className="error" role="alert">{error}</p>
      ) : !hasAnySchedule ? (
        setupPrompt || (
          <div className="empty-state">
            <div className="empty-state__icon" aria-hidden="true">📚</div>
            <p className="empty-state__title">No study plan yet</p>
            <p className="empty-state__body">
              Add a course and generate a schedule to see your daily plan here.
            </p>
            <button className="btn-primary" onClick={onAddCourse}>Add a course</button>
          </div>
        )
      ) : (
        <>
          {setupPrompt}
          <div className="stat-grid">
            <div className="stat-tile">
              <span className="stat-tile__label">Today</span>
              <div className="stat-tile__row">
                <ProgressRing value={pct} done={done === tasks.length && tasks.length > 0}>
                  {done}/{tasks.length}
                </ProgressRing>
                <span className="stat-tile__sub">Topics today</span>
              </div>
            </div>

            <div className="stat-tile">
              <span className="stat-tile__label">Streak</span>
              <div className="stat-tile__value">{streak}</div>
              <div className="stat-tile__sub">day streak</div>
            </div>

            <div className="stat-tile">
              <span className="stat-tile__label">Courses</span>
              <div className="stat-tile__value">{activeCourses}</div>
              <div className="stat-tile__sub">active</div>
            </div>

            <div className={`stat-tile${nextA && nextA.days <= 3 ? ' stat-tile--urgent' : ''}`}>
              <span className="stat-tile__label">Next up</span>
              <div className="stat-tile__value">{nextA ? dayLabel(nextA.days) : '—'}</div>
              <div className="stat-tile__sub">
                {nextA ? `${nextA.course} ${nextA.type}` : 'Nothing scheduled'}
              </div>
            </div>
          </div>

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

          {(assessments.length > 0 || upcomingDays.length > 0) && (
            <section className="dash-section">
              <div className="section-header">
                <span className="eyebrow">Upcoming</span>
              </div>
              <div>
                {assessments.map((a) => (
                  <div className="assessment-row" key={`${a.course}-${a.date}`}>
                    <span>{a.course}</span>
                    <span className="badge">{a.type}</span>
                    <span>{dayLabel(a.days, { capitalize: false })}</span>
                  </div>
                ))}
                {upcomingDays.map((d) => (
                  <div className="assessment-row" key={d.date}>
                    <span>{shortDate(d.date)}</span>
                    <span className="section-header__meta">
                      {d.count} task{d.count === 1 ? '' : 's'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {courses.length > 0 && (
            <section className="dash-section">
              <div className="section-header">
                <span className="eyebrow">Course progress</span>
              </div>
              <div className="course-progress">
                {courseProgress.map((c) => (
                  <div className="course-progress__card" key={c.id}>
                    <div className="course-progress__name">{c.name}</div>
                    <div className="course-progress__meta">{c.done} / {c.total} topics</div>
                    <div
                      className="progress-bar"
                      role="progressbar"
                      aria-valuenow={c.pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${c.name} progress`}
                    >
                      <div
                        className={`progress-bar__fill${c.pct === 100 ? ' progress-bar__fill--done' : ''}`}
                        style={{ width: `${c.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <RescheduleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onRescheduled={handleRescheduled}
      />
    </div>
  );
}
