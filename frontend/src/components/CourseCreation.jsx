import { useState } from 'react';
import { API_BASE } from '../lib/api';

export default function CourseCreation({ onSuccess }) {
  const [courseName, setCourseName] = useState('');
  const [mode, setMode] = useState('pdf');
  const [file, setFile] = useState(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (mode === 'pdf' && !file) return setError('Please select a PDF file.');
    if (mode === 'text' && !text.trim()) return setError('Please paste your syllabus text.');

    setLoading(true);
    try {
      const body = new FormData();
      body.append('courseName', courseName.trim() || 'Untitled Course');
      if (mode === 'pdf') {
        body.append('syllabus', file);
      } else {
        body.append('syllabusText', text);
      }

      const res = await fetch(`${API_BASE}/upload`, { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      onSuccess(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="screen screen--narrow">
      <h1>Add a Course</h1>
      <p className="subtitle">Upload a syllabus and we&rsquo;ll extract its modules and concepts.</p>
      <form onSubmit={handleSubmit}>
        <label>
          Course name
          <input
            type="text"
            value={courseName}
            onChange={(e) => setCourseName(e.target.value)}
            placeholder="e.g. COMP 3310 — Operating Systems"
          />
        </label>

        <div>
          <div style={{ fontSize: '0.9rem', fontWeight: 600, color: '#333', marginBottom: '0.4rem' }}>
            Syllabus
          </div>
          <div className="toggle" role="group" aria-label="Syllabus input method" style={{ marginBottom: '0.6rem' }}>
            <button type="button" className={mode === 'pdf' ? 'active' : ''} aria-pressed={mode === 'pdf'} onClick={() => setMode('pdf')}>
              Upload PDF
            </button>
            <button type="button" className={mode === 'text' ? 'active' : ''} aria-pressed={mode === 'text'} onClick={() => setMode('text')}>
              Paste text
            </button>
          </div>

          {mode === 'pdf' ? (
            <input
              type="file"
              accept=".pdf"
              onChange={(e) => setFile(e.target.files[0] ?? null)}
            />
          ) : (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste your syllabus here…"
            />
          )}
        </div>

        {error && <p className="error">{error}</p>}

        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? 'Parsing syllabus…' : 'Parse Syllabus'}
        </button>
      </form>
    </div>
  );
}
