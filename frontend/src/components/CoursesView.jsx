import { useState, useEffect } from 'react';
import { API_BASE } from '../lib/api';

function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function pluralize(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export default function CoursesView({ onAddCourse, onChanged = () => {} }) {
  const [courses, setCourses] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  function fetchCourses() {
    setLoading(true);
    setError(null);
    fetch(`${API_BASE}/courses`)
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load courses.');
        return r.json();
      })
      .then((data) => setCourses(data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchCourses();
  }, []);

  async function handleDelete(course) {
    const confirmed = window.confirm(
      `Delete "${course.name}"? This also removes its tasks from your schedule.`,
    );
    if (!confirmed) return;

    setActionError(null);
    setDeletingId(course.id);
    try {
      const res = await fetch(`${API_BASE}/courses/${encodeURIComponent(course.id)}`, {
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

  if (loading) {
    return (
      <div className="screen">
        <p className="subtitle">Loading courses…</p>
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
        <button className="btn-reschedule" onClick={fetchCourses}>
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
        <p className="empty-courses">No courses yet. Add your first course to get started.</p>
      ) : (
        <div className="course-list">
          {courses.map((course) => {
            const createdDate = formatDate(course.createdAt);
            return (
              <div key={course.id} className="course-card">
                <div className="course-card-info">
                  <span className="course-card-name">{course.name}</span>
                  <span className="course-card-meta">
                    {pluralize(course.moduleCount, 'module')} ·{' '}
                    {pluralize(course.conceptCount, 'concept')} ·{' '}
                    {pluralize(course.assessmentCount, 'assessment')}
                  </span>
                  {createdDate && (
                    <span className="course-card-date">Added {createdDate}</span>
                  )}
                </div>
                <button
                  className="btn-delete"
                  onClick={() => handleDelete(course)}
                  disabled={deletingId === course.id}
                  aria-label={`Delete ${course.name}`}
                >
                  {deletingId === course.id ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
