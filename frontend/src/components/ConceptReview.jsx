import { useState } from 'react';
import { API_BASE } from '../lib/api';

export default function ConceptReview({ courseData, onConfirm }) {
  const [modules, setModules] = useState(courseData.modules);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  function renameConcept(mi, ci, name) {
    setModules((prev) =>
      prev.map((mod, i) =>
        i !== mi ? mod : {
          ...mod,
          concepts: mod.concepts.map((c, j) => j !== ci ? c : { ...c, name }),
        }
      )
    );
  }

  function removeConcept(mi, ci) {
    setModules((prev) =>
      prev.map((mod, i) =>
        i !== mi ? mod : { ...mod, concepts: mod.concepts.filter((_, j) => j !== ci) }
      )
    );
  }

  function moveConcept(mi, ci, dir) {
    setModules((prev) =>
      prev.map((mod, i) => {
        if (i !== mi) return mod;
        const concepts = [...mod.concepts];
        const target = ci + dir;
        if (target < 0 || target >= concepts.length) return mod;
        [concepts[ci], concepts[target]] = [concepts[target], concepts[ci]];
        return { ...mod, concepts };
      })
    );
  }

  async function handleConfirm() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/upload/confirm/${courseData.courseId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modules }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to save.');
      }
      onConfirm();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <div className="screen screen--narrow">
      <h1>{courseData.name}</h1>
      <p className="subtitle">
        Review your parsed concepts. Rename, remove, or reorder before confirming.
      </p>

      <div className="modules">
        {modules.map((mod, mi) => (
          <div key={mi} className="module-card">
            <h2>{mod.name}</h2>

            {mod.assessmentDates?.length > 0 && (
              <ul className="assessment-dates">
                {mod.assessmentDates.map((a, i) => (
                  <li key={i}>
                    {a.type}{a.date ? ` — ${a.date}` : ''}{a.description ? `: ${a.description}` : ''}
                  </li>
                ))}
              </ul>
            )}

            <ul className="concept-list">
              {mod.concepts.map((concept, ci) => (
                <li key={ci} className="concept-item">
                  <input
                    type="text"
                    value={concept.name}
                    onChange={(e) => renameConcept(mi, ci, e.target.value)}
                  />
                  <span className="difficulty-badge">D: {concept.difficulty}/5</span>
                  <div className="concept-actions">
                    <button
                      onClick={() => moveConcept(mi, ci, -1)}
                      disabled={ci === 0}
                      title="Move up"
                    >↑</button>
                    <button
                      onClick={() => moveConcept(mi, ci, 1)}
                      disabled={ci === mod.concepts.length - 1}
                      title="Move down"
                    >↓</button>
                    <button onClick={() => removeConcept(mi, ci)} title="Remove">×</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {error && <p className="error" style={{ marginTop: '1rem' }}>{error}</p>}

      <div className="confirm-row">
        <button className="btn-primary" onClick={handleConfirm} disabled={saving}>
          {saving ? 'Saving…' : 'Confirm & Save'}
        </button>
      </div>
    </div>
  );
}
