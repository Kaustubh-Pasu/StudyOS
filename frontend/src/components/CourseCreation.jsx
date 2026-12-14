import { useState } from 'react';
import { requestJSON } from '../lib/api';
import { NO_DOCUMENT, addDocument, documentProblem } from '../lib/documents';
import DocumentInput from './DocumentInput';

export default function CourseCreation({ onSuccess }) {
  const [courseName, setCourseName] = useState('');
  const [document, setDocument] = useState(NO_DOCUMENT);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Leaving this screen doesn't cancel the upload: the server stores the course anyway.
  async function handleSubmit(e) {
    e.preventDefault();
    const problem = documentProblem(document);
    setError(problem);
    if (problem) return;

    setLoading(true);
    try {
      const body = new FormData();
      body.append('courseName', courseName.trim() || 'Untitled Course');
      addDocument(body, document);
      onSuccess(await requestJSON('/upload', { method: 'POST', body }, 'Upload failed.'));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="screen screen--narrow">
      <h1>Add a Course</h1>
      <p className="subtitle">Upload a syllabus and we&rsquo;ll extract its modules and topics.</p>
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

        <DocumentInput
          document={document}
          onChange={setDocument}
          textPlaceholder="Paste your syllabus here…"
          disabled={loading}
        />

        {error && <p className="error" role="alert">{error}</p>}

        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? 'Parsing syllabus…' : 'Parse Syllabus'}
        </button>
      </form>
    </div>
  );
}
