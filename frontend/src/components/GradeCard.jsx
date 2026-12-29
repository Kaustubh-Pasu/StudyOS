import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { requestJSON, sendJSON } from '../lib/api';
import { useCourseStyle } from '../lib/courseColor';
import {
  assessmentSuggestions,
  describeStanding,
  formatPercent,
  isDraftDirty,
  itemPercent,
  liveStanding,
  toDraft,
  validateDraft,
  weightNotice,
} from '../lib/grades';
import Icon from './Icon';
import ProgressBar from './ProgressBar';

function makeEmptyRow(key, name = '') {
  return { key, id: null, name, weight: '', score: '', maxScore: '100' };
}

// Drafts that could not be saved when Progress was left, so they are still there on return.
const pendingDrafts = new Map();

export function forgetGradeDrafts() {
  pendingDrafts.clear();
}

async function saveDraft(courseId, draft) {
  const checked = validateDraft(draft);
  if (checked.error) return { error: checked.error };
  try {
    const updated = await sendJSON(
      `/grades/${encodeURIComponent(courseId)}`,
      'PUT',
      checked.value,
      'Failed to save grades.'
    );
    pendingDrafts.delete(courseId);
    return { updated };
  } catch (err) {
    pendingDrafts.set(courseId, draft);
    return { error: err.message };
  }
}

export default function GradeCard({ course, onSaved }) {
  const courseStyle = useCourseStyle();
  const headingId = useId();
  const [saved, setSaved] = useState(course);
  const [draft, setDraft] = useState(() => pendingDrafts.get(course.courseId) ?? toDraft(course));
  const [whatIfDraft, setWhatIfDraft] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const nextKeyRef = useRef(1);
  const focusIdRef = useRef(null);
  const lastSavedRef = useRef(course);
  const draftRef = useRef(draft);
  const savedRef = useRef(saved);
  const onSavedRef = useRef(onSaved);
  draftRef.current = draft;
  savedRef.current = saved;
  onSavedRef.current = onSaved;

  const whatIf = whatIfDraft !== null;
  const activeDraft = whatIf ? whatIfDraft : draft;

  useEffect(() => {
    if (course === lastSavedRef.current) return;
    lastSavedRef.current = course;
    setSaved(course);
    setDraft(pendingDrafts.get(course.courseId) ?? toDraft(course));
    setWhatIfDraft(null);
    setSaveError(null);
    setSavedNotice(false);
  }, [course]);

  // Offer rows from the course's assessments when no grade items exist yet.
  useEffect(() => {
    if (saved.items.length > 0) {
      setSuggestions([]);
      setLoadError(null);
      return undefined;
    }
    const controller = new AbortController();
    setLoadError(null);
    requestJSON(
      `/courses/${encodeURIComponent(saved.courseId)}`,
      { signal: controller.signal },
      'Failed to load course assessments.'
    )
      .then((detail) => setSuggestions(assessmentSuggestions(detail)))
      .catch((err) => {
        if (err.name !== 'AbortError') setLoadError(err.message);
      });
    return () => controller.abort();
  }, [saved.courseId, saved.items.length]);

  // Grades are saved with a button, so leaving Progress would otherwise drop the draft.
  useEffect(() => () => {
    const currentDraft = draftRef.current;
    const currentSaved = savedRef.current;
    if (!isDraftDirty(currentDraft, currentSaved)) return;
    pendingDrafts.set(currentSaved.courseId, currentDraft);
    saveDraft(currentSaved.courseId, currentDraft).then(({ updated }) => {
      if (updated) onSavedRef.current?.(updated);
    });
  }, []);

  useLayoutEffect(() => {
    if (!focusIdRef.current) return;
    const id = focusIdRef.current;
    focusIdRef.current = null;
    document.getElementById(id)?.focus();
  });

  function takeKey() {
    const key = `new-${nextKeyRef.current}`;
    nextKeyRef.current += 1;
    return key;
  }

  function updateActiveDraft(updater) {
    setSaveError(null);
    setSavedNotice(false);
    if (whatIf) {
      setWhatIfDraft((prev) => updater(prev));
    } else {
      setDraft((prev) => updater(prev));
    }
  }

  function updateTarget(value) {
    updateActiveDraft((prev) => ({ ...prev, target: value }));
  }

  function updateRow(key, field, value) {
    updateActiveDraft((prev) => ({
      ...prev,
      items: prev.items.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    }));
  }

  function removeRow(key) {
    updateActiveDraft((prev) => ({
      ...prev,
      items: prev.items.filter((row) => row.key !== key),
    }));
  }

  function addBlankRow() {
    const key = takeKey();
    focusIdRef.current = `grade-name-${saved.courseId}-${key}`;
    updateActiveDraft((prev) => ({
      ...prev,
      items: [...prev.items, makeEmptyRow(key)],
    }));
  }

  function addSuggestedRows() {
    const rows = suggestions.map((name) => makeEmptyRow(takeKey(), name));
    if (rows.length === 0) return;
    focusIdRef.current = `grade-weight-${saved.courseId}-${rows[0].key}`;
    updateActiveDraft((prev) => ({
      ...prev,
      items: [...prev.items, ...rows],
    }));
  }

  function toggleWhatIf() {
    setSaveError(null);
    setSavedNotice(false);
    if (whatIf) {
      setWhatIfDraft(null);
    } else {
      setWhatIfDraft({
        target: draft.target,
        items: draft.items.map((row) => ({ ...row })),
      });
    }
  }

  function handleDiscard() {
    pendingDrafts.delete(saved.courseId);
    setDraft(toDraft(saved));
    setSaveError(null);
    setSavedNotice(false);
  }

  async function handleSave() {
    const checked = validateDraft(draft);
    if (checked.error) {
      setSaveError(checked.error);
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      const result = await saveDraft(saved.courseId, draft);
      if (result.error) {
        setSaveError(result.error);
        return;
      }
      lastSavedRef.current = result.updated;
      setSaved(result.updated);
      setDraft(toDraft(result.updated));
      setSavedNotice(true);
      onSaved(result.updated);
    } finally {
      setSaving(false);
    }
  }

  const { target, standing: metrics } = liveStanding(activeDraft);
  const sentence = describeStanding(metrics, target);
  const weightWarning = weightNotice(metrics.totalWeight, activeDraft.items.length);
  const dirty = !whatIf && isDraftDirty(draft, saved);

  return (
    <article
      className="card grade-card"
      style={courseStyle(saved.courseId)}
      aria-labelledby={headingId}
    >
      <div className="grade-card__head">
        <div className="grade-card__title-wrap">
          <span className="course-dot" aria-hidden="true" />
          <h2 id={headingId} className="grade-card__title">{saved.courseName}</h2>
        </div>
        <div className="grade-card__head-actions">
          {metrics.current !== null ? (
            <span className="grade-card__current">
              <strong className="grade-card__current-num">{formatPercent(metrics.current)}%</strong>
              <span>current</span>
            </span>
          ) : (
            <span className="grade-card__current-empty">No scores yet</span>
          )}
          <button
            type="button"
            className={`btn-secondary btn-secondary--small${whatIf ? ' grade-card__whatif--active' : ''}`}
            aria-pressed={whatIf}
            onClick={toggleWhatIf}
          >
            What if
          </button>
        </div>
      </div>

      <div className="grade-card__summary">
        <label className="grade-target">
          <span>Target %</span>
          <input
            type="number"
            className="grades-input grades-input--num"
            min="0"
            max="100"
            step="any"
            inputMode="decimal"
            placeholder="90"
            aria-label={`Target percent for ${saved.courseName}`}
            value={activeDraft.target}
            onChange={(e) => updateTarget(e.target.value)}
          />
        </label>
        <div className="grade-card__standing">
          <p className="grade-card__sentence">{sentence}</p>
          {metrics.totalWeight > 0 && metrics.current !== null && (
            <div className="grade-card__meter">
              <ProgressBar
                value={Math.min(100, Math.max(0, metrics.current))}
                label={`${saved.courseName} current grade`}
              />
              <p className="grade-card__meta">
                Graded {formatPercent(metrics.gradedWeight)}% of {formatPercent(metrics.totalWeight)}%
                {metrics.gradedWeight < metrics.totalWeight &&
                  ` · Possible ${formatPercent(metrics.lowest)}%–${formatPercent(metrics.highest)}%`}
              </p>
            </div>
          )}
        </div>
      </div>

      {whatIf && (
        <div className="notice notice--accent grade-card__notice">
          <Icon name="spark" />
          <div className="notice__text">
            <p className="notice__title">What-if mode</p>
            <p>Try scores below without saving.</p>
          </div>
          <button
            type="button"
            className="btn-secondary btn-secondary--small"
            onClick={toggleWhatIf}
          >
            Exit what-if
          </button>
        </div>
      )}

      {weightWarning && (
        <div className="notice notice--warn grade-card__notice">
          <Icon name="alert" />
          <p className="notice__text">{weightWarning}</p>
        </div>
      )}

      {activeDraft.items.length === 0 && suggestions.length > 0 && !whatIf && (
        <div className="notice grade-card__notice">
          <Icon name="courses" />
          <div className="notice__text">
            <p className="notice__title">Assessments from this course</p>
            <p>{suggestions.join(', ')}</p>
          </div>
          <button
            type="button"
            className="btn-secondary btn-secondary--small"
            onClick={addSuggestedRows}
          >
            Add assessment rows
          </button>
        </div>
      )}

      {activeDraft.items.length > 0 && (
        <table className="grades-table">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Weight %</th>
              <th scope="col">Score</th>
              <th scope="col">Out of</th>
              <th scope="col">Grade</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {activeDraft.items.map((row, index) => {
              const rowLabel = row.name.trim() || `item ${index + 1}`;
              const pct = itemPercent(row);
              return (
                <tr key={row.key} className="grades-table__row">
                  <td className="grades-table__name">
                    <input
                      id={`grade-name-${saved.courseId}-${row.key}`}
                      type="text"
                      className="grades-input"
                      placeholder="Assessment name"
                      aria-label={`Item ${index + 1} name`}
                      value={row.name}
                      onChange={(e) => updateRow(row.key, 'name', e.target.value)}
                    />
                  </td>
                  <td className="grades-table__weight">
                    <input
                      id={`grade-weight-${saved.courseId}-${row.key}`}
                      type="number"
                      className="grades-input grades-input--num"
                      min="0"
                      max="100"
                      step="any"
                      inputMode="decimal"
                      placeholder="0"
                      aria-label={`Weight for ${rowLabel}`}
                      value={row.weight}
                      onChange={(e) => updateRow(row.key, 'weight', e.target.value)}
                    />
                  </td>
                  <td className="grades-table__score">
                    <input
                      type="number"
                      className="grades-input grades-input--num"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      placeholder="—"
                      aria-label={`Score for ${rowLabel}`}
                      value={row.score}
                      onChange={(e) => updateRow(row.key, 'score', e.target.value)}
                    />
                  </td>
                  <td className="grades-table__max">
                    <input
                      type="number"
                      className="grades-input grades-input--num"
                      min="0"
                      step="any"
                      inputMode="decimal"
                      placeholder="100"
                      aria-label={`Max score for ${rowLabel}`}
                      value={row.maxScore}
                      onChange={(e) => updateRow(row.key, 'maxScore', e.target.value)}
                    />
                  </td>
                  <td className="grades-table__pct" aria-label={`Percent for ${rowLabel}`}>
                    {pct !== null ? `${pct}%` : '—'}
                  </td>
                  <td className="grades-table__remove">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove ${rowLabel}`}
                      onClick={() => removeRow(row.key)}
                    >
                      <Icon name="trash" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {loadError && (
        <p className="error grade-card__error" role="alert">{loadError}</p>
      )}

      {saveError && (
        <p className="error grade-card__error" role="alert">{saveError}</p>
      )}

      <div className="grade-card__foot">
        <div className="grade-card__foot-left">
          <button
            type="button"
            className="btn-secondary btn-secondary--small"
            onClick={addBlankRow}
          >
            <Icon name="plus" />
            Add item
          </button>
          <span className="grade-card__weight-total">
            Total weight: {formatPercent(metrics.totalWeight)}%
          </span>
        </div>
        {!whatIf && (
          <div className="grade-card__foot-right">
            {savedNotice && !dirty && (
              <span className="success" role="status">Saved</span>
            )}
            {dirty && (
              <>
                <button
                  type="button"
                  className="btn-secondary btn-secondary--small"
                  disabled={saving}
                  onClick={handleDiscard}
                >
                  Discard
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={saving}
                  onClick={handleSave}
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
