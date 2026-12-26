import { useState, useEffect } from 'react';
import { API_BASE } from '../lib/api';
import { localToday } from '../lib/today';
import { dayLabel, perCourseProgress, upcomingAssessments } from '../lib/dashboard';
import { useCourseStyle } from '../lib/courseColor';
import { formatDate, pluralize } from '../lib/format';
import { isSampleCourse, removeSample } from '../lib/sampleData';
import EmptyState from './EmptyState';
import Icon from './Icon';
import ProgressBar from './ProgressBar';

function CourseCard({ course, progress, busy, deleting, onEdit, onDelete }) {
  const courseStyle = useCourseStyle();
  const [next] = upcomingAssessments([course], localToday());
  const createdDate = formatDate(course.createdAt);
  return (
    <article className="course-card" style={courseStyle(course.id)}>
      <h2 className="course-card__name">{course.name}</h2>
      <p className="course-card__meta">
        {pluralize(course.moduleCount, 'module')} · {pluralize(course.conceptCount, 'topic')} ·{' '}
        {pluralize(course.assessmentCount, 'assessment')}
      </p>
      {!course.confirmedAt && <p className="badge badge--warn">Not reviewed yet</p>}
      {next && (
        <p className="course-card__next">
          <Icon name="flag" />
          {next.description || next.type || 'Assessment'} {dayLabel(next.days, { capitalize: false })}
        </p>
      )}
      {progress?.total > 0 && (
        <div className="course-card__progress">
          <ProgressBar value={progress.pct} label={`${course.name} progress`} />
          <span>{progress.done} / {progress.total} topics</span>
        </div>
      )}
      <div className="course-card__foot">
        <span>{createdDate && `Added ${createdDate}`}</span>
        <button
          type="button"
          className="btn-delete"
          onClick={onDelete}
          disabled={deleting}
          aria-label={`Delete ${course.name}`}
        >
          {deleting ? 'Deleting…' : 'Delete'}
        </button>
        <button
          type="button"
          className="btn-secondary btn-secondary--small"
          onClick={onEdit}
          disabled={busy || deleting}
          aria-label={`${course.confirmedAt ? 'Edit' : 'Finish review of'} ${course.name}`}
        >
          {course.confirmedAt ? 'Edit' : 'Finish review'}
        </button>
      </div>
    </article>
  );
}

function SampleNotice({ ids, onRemoved, onError }) {
  const [busy, setBusy] = useState(false);

  async function handleRemove() {
    setBusy(true);
    try {
      await removeSample(ids);
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
      onRemoved(); // some may be gone even after an error
    }
  }

  return (
    <div className="notice notice--accent">
      <Icon name="spark" />
      <div className="notice__text">
        <p className="notice__title">You&apos;re exploring a sample semester</p>
        <p>Remove its courses when you want to add your own.</p>
      </div>
      <button type="button" className="btn-secondary" disabled={busy} onClick={handleRemove}>
        {busy ? 'Removing…' : 'Remove the sample'}
      </button>
    </div>
  );
}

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

  function reloadAll() {
    fetchAll(new AbortController().signal);
  }

  function content() {
    if (loading) {
      return (
        <div className="course-grid" aria-hidden="true">
          <div className="skeleton" style={{ height: '12rem' }} />
          <div className="skeleton" style={{ height: '12rem' }} />
        </div>
      );
    }
    if (error) {
      return (
        <>
          <p className="error" role="alert">{error}</p>
          <button type="button" className="btn-secondary" onClick={reloadAll}>Try again</button>
        </>
      );
    }
    if (courses.length === 0) {
      return (
        <EmptyState icon="courses" title="No courses yet" body="Add your first course to generate a study plan.">
          <button type="button" className="btn-primary" onClick={onAddCourse}>Add a course</button>
        </EmptyState>
      );
    }
    return (
      <>
        {courses.some((course) => isSampleCourse(course.id)) && (
          <SampleNotice
            ids={courses.map((course) => course.id)}
            onError={setActionError}
            onRemoved={() => {
              reloadAll();
              onChanged();
            }}
          />
        )}
        <div className="course-grid">
          {courses.map((course) => (
            <CourseCard
              key={course.id}
              course={course}
              progress={progressById[course.id]}
              busy={openingId !== null}
              deleting={deletingId === course.id}
              onEdit={() => handleEdit(course)}
              onDelete={() => handleDelete(course)}
            />
          ))}
        </div>
      </>
    );
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Courses</h1>
        {courses?.length > 0 && (
          <div className="screen-head__actions">
            <button type="button" className="btn-primary" onClick={onAddCourse}>Add a course</button>
          </div>
        )}
      </div>
      {actionError && <p className="error" role="alert">{actionError}</p>}
      {content()}
    </div>
  );
}
