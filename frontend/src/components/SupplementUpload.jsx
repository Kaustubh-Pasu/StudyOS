import { useState } from 'react';
import { API_BASE } from '../lib/api';

export default function SupplementUpload({ courseData: initialData, onSuccess }) {
  const [current, setCurrent] = useState(initialData);
  const [mode, setMode] = useState('pdf');
  const [file, setFile] = useState(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const flaggedModules = current.flaggedModules || [];

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (mode === 'pdf' && !file) return setError('Please select a PDF file.');
    if (mode === 'text' && !text.trim()) return setError('Please paste the material text.');

    setLoading(true);
    try {
      const body = new FormData();
      body.append('courseId', current.courseId);
      body.append('moduleNames', JSON.stringify(flaggedModules));
      if (mode === 'pdf') {
        body.append('syllabus', file);
      } else {
        body.append('syllabusText', text);
      }

      const res = await fetch(`${API_BASE}/upload/supplement`, { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Supplement upload failed.');

      setFile(null);
      setText('');

      if (data.flaggedModules?.length === 0) {
        onSuccess(data);
      } else {
        setCurrent(data);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="screen screen--narrow">
      <h1>{current.name}</h1>
      <p className="subtitle">
        The following modules had no concepts extracted from the syllabus:
      </p>

      <ul className="flagged-list">
        {flaggedModules.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ul>

      <p className="subtitle">
        Upload a textbook or outside material and we'll extract the missing
        concepts. You can upload multiple documents — submit one at a time.
      </p>

      <form onSubmit={handleSubmit}>
        <div className="toggle" role="group" aria-label="Material input method" style={{ marginBottom: '0.6rem' }}>
          <button
            type="button"
            className={mode === 'pdf' ? 'active' : ''}
            aria-pressed={mode === 'pdf'}
            onClick={() => setMode('pdf')}
          >
            Upload PDF
          </button>
          <button
            type="button"
            className={mode === 'text' ? 'active' : ''}
            aria-pressed={mode === 'text'}
            onClick={() => setMode('text')}
          >
            Paste text
          </button>
        </div>

        {mode === 'pdf' ? (
          <input
            key={file ? 'has-file' : 'empty'}
            type="file"
            accept=".pdf"
            onChange={(e) => setFile(e.target.files[0] ?? null)}
          />
        ) : (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste textbook content or notes here…"
          />
        )}

        {error && <p className="error">{error}</p>}

        <div className="confirm-row">
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Processing…' : 'Extract Concepts'}
          </button>
          <button
            type="button"
            style={{ marginLeft: '0.75rem' }}
            onClick={() => onSuccess(current)}
            disabled={loading}
          >
            Proceed to Review
          </button>
        </div>
      </form>
    </div>
  );
}
