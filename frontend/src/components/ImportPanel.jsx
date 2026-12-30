import { useState, useEffect, useRef } from 'react';
import { formatDate, pluralize } from '../lib/format';

const STATUS_NOTES = {
  same_name: 'You already have a course with this name',
  already_here: 'Already here',
};

function fileDetails(summary) {
  const exported = formatDate(summary.exportedAt);
  const count = pluralize(summary.courses.length, 'course');
  return exported ? `exported ${exported} · ${count}` : count;
}

function replaceWarning(summary, currentCourseCount) {
  const incoming = pluralize(summary.courses.length, 'course');
  if (currentCourseCount === 0) return `StudyOS will hold the ${incoming} in this file and its to-dos, and nothing else.`;
  const current = pluralize(currentCourseCount, 'course');
  return `Your ${current}, plan, progress and study hours are replaced by the ${incoming} in this file. ` +
    'So are your to-dos, notes, recall cards, grades and study time.';
}

// The file may be a classmate's, so say whose progress and hours come with it.
function replaceBringsIn(summary) {
  const contents = summary.hasPreferences ? 'finished work and study hours' : 'finished work';
  return `This brings in the file's ${contents}. If the file is someone else's, choose "Add courses", which leaves those out.`;
}

function CourseChoice({ course, checked, onToggle }) {
  const note = STATUS_NOTES[course.status];
  return (
    <li>
      <label className="choice">
        <input
          type="checkbox"
          checked={checked}
          disabled={course.status === 'already_here'}
          onChange={onToggle}
        />
        <span>
          {course.name}
          <span className="choice__note">
            {pluralize(course.conceptCount, 'topic')}
            {note && ` · ${note}`}
          </span>
        </span>
      </label>
    </li>
  );
}

// The choices for one checked file. Nothing is written until onImport, which
// gets the body of POST /data/import apart from the file and today's date.
//
// Not a <form>: Enter on a radio or checkbox would submit it, and replacing
// everything can't be undone. Only the action button may start an import.
export default function ImportPanel({
  fileName,
  summary,
  currentCourseCount,
  busy,
  onImport,
  onCancel,
  onExport,
}) {
  // With no courses yet, the file is most likely the student's own backup.
  const [mode, setMode] = useState(currentCourseCount === 0 ? 'replace' : 'add');
  const [courseIds, setCourseIds] = useState(() =>
    summary.courses.filter((course) => course.status === 'new').map((course) => course.id)
  );
  const [includeFinished, setIncludeFinished] = useState(false);
  const headingRef = useRef(null);

  useEffect(() => headingRef.current.focus(), []);

  function toggleCourse(id) {
    setCourseIds((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));
  }

  function handleImport() {
    onImport(mode === 'add' ? { mode, courseIds, includeFinished } : { mode });
  }

  const addLabel =
    courseIds.length === 0 ? 'Add courses' : `Add ${pluralize(courseIds.length, 'course')}`;

  return (
    <section className="data-panel" aria-labelledby="import-title">
      <h3 id="import-title" className="data-panel__title" ref={headingRef} tabIndex={-1}>
        {fileName} <span className="label-hint">· {fileDetails(summary)}</span>
      </h3>

      <fieldset className="data-panel__options" disabled={busy}>
        <legend className="sr-only">How to import this file</legend>

        <div>
          <label className="choice choice--main">
            <input
              type="radio"
              name="import-mode"
              checked={mode === 'add'}
              onChange={() => setMode('add')}
            />
            Add courses to what I have
          </label>
          {mode === 'add' && (
            <div className="choice-details">
              {summary.courses.length === 0 && <p>This file has no courses.</p>}
              <ul className="choice-list" aria-label="Courses in this file">
                {summary.courses.map((course) => (
                  <CourseChoice
                    key={course.id}
                    course={course}
                    checked={courseIds.includes(course.id)}
                    onToggle={() => toggleCourse(course.id)}
                  />
                ))}
              </ul>
              <label className="choice">
                <input
                  type="checkbox"
                  checked={includeFinished}
                  onChange={(e) => setIncludeFinished(e.target.checked)}
                />
                Include finished work (choose this if the file is yours)
              </label>
              <p>Your study days and hours stay the same. Your plan is rebuilt from today.</p>
            </div>
          )}
        </div>

        <div>
          <label className="choice choice--main">
            <input
              type="radio"
              name="import-mode"
              checked={mode === 'replace'}
              aria-describedby="replace-warning"
              onChange={() => setMode('replace')}
            />
            Replace everything
          </label>
          <div className="choice-details">
            <p id="replace-warning">
              {`${replaceWarning(summary, currentCourseCount)} ${replaceBringsIn(summary)}`}
              {!summary.hasPreferences &&
                ' The file has no study days or hours, so you will need to set them again.'}
            </p>
            {mode === 'replace' && currentCourseCount > 0 && (
              <button type="button" className="btn-secondary" onClick={onExport}>
                Export current data first
              </button>
            )}
          </div>
        </div>
      </fieldset>

      <div className="data-panel__actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        {mode === 'add' ? (
          <button
            type="button"
            className="btn-primary"
            disabled={busy || courseIds.length === 0}
            onClick={handleImport}
          >
            {addLabel}
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary btn-primary--danger"
            disabled={busy}
            onClick={handleImport}
          >
            Replace everything
          </button>
        )}
      </div>
    </section>
  );
}
