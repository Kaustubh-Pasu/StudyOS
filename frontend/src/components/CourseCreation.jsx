import { useState } from 'react';
import { requestJSON } from '../lib/api';
import { NO_DOCUMENT, addDocument, describeDocument, documentProblem } from '../lib/documents';
import { loadSample } from '../lib/sampleData';
import DocumentInput from './DocumentInput';
import WizardSteps from './WizardSteps';

// For someone who wants to look around first.
function SampleOffer({ disabled, onLoaded, onError }) {
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    onError(null);
    try {
      await loadSample();
      onLoaded();
    } catch (err) {
      onError(err.message);
      setLoading(false);
    }
  }

  return (
    <aside className="sample-offer">
      <div>
        <h2>Just looking around?</h2>
        <p>Open a made-up semester with four courses. No syllabus or AI key needed.</p>
      </div>
      <button type="button" className="btn-secondary" disabled={disabled || loading} onClick={handleClick}>
        {loading ? 'Loading…' : 'Explore a sample'}
      </button>
    </aside>
  );
}

// `onSampleLoaded` is only given when there are no courses yet.
export default function CourseCreation({ onSuccess, onSampleLoaded }) {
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
      <WizardSteps current={1} />
      <h1>Add a Course</h1>
      <p className="subtitle">
        Give StudyOS the syllabus. It finds the topics and exam dates, and you check them next.
      </p>
      <form onSubmit={handleSubmit}>
        <label>
          Course name
          <input
            type="text"
            value={courseName}
            onChange={(e) => setCourseName(e.target.value)}
            placeholder="e.g. CS 2114: Data Structures"
          />
        </label>

        <DocumentInput
          document={document}
          onChange={setDocument}
          textPlaceholder="Paste your syllabus here…"
          disabled={loading}
        />

        {error && <p className="error" role="alert">{error}</p>}

        {loading && (
          <div className="reading" role="status">
            <span className="reading__page" aria-hidden="true" />
            <p>
              Reading {describeDocument(document)}… This can take a minute, or longer with a local
              model.
            </p>
          </div>
        )}
        <button type="submit" className="btn-primary btn-primary--large" disabled={loading}>
          {loading ? 'Parsing syllabus…' : 'Parse Syllabus'}
        </button>
      </form>
      {onSampleLoaded && (
        <SampleOffer disabled={loading} onLoaded={onSampleLoaded} onError={setError} />
      )}
    </div>
  );
}
