import { useEffect, useState } from 'react';
import { requestJSON } from '../lib/api';
import EmptyState from './EmptyState';
import GradeCard from './GradeCard';

export default function GradesPanel() {
  const [courses, setCourses] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    requestJSON('/grades', { signal: controller.signal }, 'Failed to load grades.')
      .then((data) => setCourses(data))
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reloadCount]);

  function handleSaved(updated) {
    setCourses((prev) =>
      prev ? prev.map((c) => (c.courseId === updated.courseId ? updated : c)) : prev
    );
  }

  if (loading) {
    return (
      <div className="skeleton-stack" aria-busy="true" aria-label="Loading grades">
        <div className="skeleton" style={{ height: '14rem' }} />
        <div className="skeleton" style={{ height: '14rem' }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="grades-error">
        <p className="error" role="alert">{error}</p>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setReloadCount((c) => c + 1)}
        >
          Try again
        </button>
      </div>
    );
  }

  if (!courses || courses.length === 0) {
    return (
      <EmptyState
        icon="progress"
        title="No courses yet"
        body="Add a course first to track grades and see what you need on what's left."
      />
    );
  }

  return (
    <div className="grades-list">
      {courses.map((course) => (
        <GradeCard key={course.courseId} course={course} onSaved={handleSaved} />
      ))}
    </div>
  );
}
