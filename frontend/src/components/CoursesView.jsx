import { useState, useEffect } from 'react';
import { API_BASE } from '../lib/api';
import { localToday } from '../lib/today';
import { perCourseProgress } from '../lib/dashboard';
import { courseDotColor } from '../lib/courseColor';
import { formatDate, pluralize } from '../lib/format';

export default function CoursesView({ onAddCourse, onChanged = () => {}, onEdit }) {
  const [courses, setCourses] = useState(null);
  const [schedule, setSchedule] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [openingId, setOpeningId] = useState(null);

  function fetchAll(signal) {
    setLoading(true);
    setError(null);
    Promise.all([
      fetch(`${API_BASE}/courses?today=${localToday()}`, { signal }).then((r) => {
        if (!r.ok) throw new Error('Failed to load courses.');
        return r.json();
      }),
      // Schedule is only used to show per-course progress — its absence (404
      // before any schedule is generated) must not fail the courses list.
      fetch(`${API_BASE}/schedule`, { signal })
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
    ])
      .then(([courseList, sched]) => {
        setCourses(courseList);
        setSchedule(sched || {});
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!signal?.aborted) setLoading(false);
      });
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchAll(controller.signal);
    return () => controller.abort();
  }, []);

  // Opening replaces this screen, unless the course can't be loaded.
  async function handleEdit(course) {
    setActionError(null);
    setOpeningId(course.id);
    try {
      await onEdit(course.id);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setOpeningId(null);
    }
  }

  async function handleDelete(course) {
    const confirmed = window.confirm(
      `Delete "${course.name}"? This also deletes its tasks and your progress in it.`,
    );
    if (!confirmed) return;

    setActionError(null);
    setDeletingId(course.id);
    try {
      const res = await fetch(`${API_BASE}/courses/${encodeURIComponent(course.id)}?today=${localToday()}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete course.');
      setCourses((prev) => prev.filter((c) => c.id !== course.id));
      onChanged();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  const progressById = {};
  if (courses) {
    perCourseProgress(schedule, courses).forEach((p) => { progressById[p.id] = p; });
  }

  if (loading) {
    return (
      <div className="screen">
        <div className="courses-header">
          <h1>Courses</h1>
        </div>
        <div className="course-grid">
          <div className="skeleton" style={{ height: '8rem' }} />
          <div className="skeleton" style={{ height: '8rem' }} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <div className="courses-header">
          <h1>Courses</h1>
          <button className="btn-primary" onClick={onAddCourse}>
            Add a course
          </button>
        </div>
        <p className="error">{error}</p>
        <button
          className="btn-secondary"
          onClick={() => {
            const controller = new AbortController();
            fetchAll(controller.signal);
          }}
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="screen">
      <div className="courses-header">
        <h1>Courses</h1>
        <button className="btn-primary" onClick={onAddCourse}>
          Add a course
        </button>
      </div>

      {actionError && (
        <p className="error action-error" role="alert">
          {actionError}
        </p>
      )}

      {courses.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__icon" aria-hidden="true">📚</div>
          <p className="empty-state__title">No courses yet</p>
          <p className="empty-state__body">Add your first course to generate a study plan.</p>
          <button className="btn-primary" onClick={onAddCourse}>Add a course</button>
        </div>
      ) : (
        <div className="course-grid">
          {courses.map((course) => {
            const createdDate = formatDate(course.createdAt);
            const p = progressById[course.id];
            return (
              <div key={course.id} className="course-card">
                <div className="course-card-head">
                  <span
                    className="course-card-dot"
                    style={{ background: courseDotColor(course.id) }}
                    aria-hidden="true"
                  />
                  <span className="course-card-name">{course.name}</span>
                  <div className="course-card-actions">
                    <button
                      className="btn-secondary btn-secondary--small"
                      onClick={() => handleEdit(course)}
                      disabled={openingId !== null || deletingId === course.id}
                      aria-label={`${course.confirmedAt ? 'Edit' : 'Finish review of'} ${course.name}`}
                    >
                      {course.confirmedAt ? 'Edit' : 'Finish review'}
                    </button>
                    <button
                      className="btn-delete"
                      onClick={() => handleDelete(course)}
                      disabled={deletingId === course.id}
                      aria-label={`Delete ${course.name}`}
                    >
                      {deletingId === course.id ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </div>

                <span className="course-card-meta">
                  {pluralize(course.moduleCount, 'module')} ·{' '}
                  {pluralize(course.conceptCount, 'concept')} ·{' '}
                  {pluralize(course.assessmentCount, 'assessment')}
                </span>

                {!course.confirmedAt && <span className="course-card-meta">Not reviewed yet</span>}

                {p && p.total > 0 && (
                  <div className="course-card-progress">
                    <div
                      className="progress-bar"
                      role="progressbar"
                      aria-valuenow={p.pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${course.name} progress`}
                    >
                      <div
                        className={`progress-bar__fill${p.done === p.total ? ' progress-bar__fill--done' : ''}`}
                        style={{ width: `${p.pct}%` }}
                      />
                    </div>
                    <span className="course-card-progress-label">
                      {p.done} / {p.total} concepts
                    </span>
                  </div>
                )}

                {createdDate && <span className="course-card-date">Added {createdDate}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
