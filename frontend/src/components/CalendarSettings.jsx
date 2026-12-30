import { useState } from 'react';
import { API_BASE } from '../lib/api';

const INCLUDE_OPTIONS = [
  { key: 'plan', label: 'Study plan' },
  { key: 'exams', label: 'Exams and quizzes' },
  { key: 'todos', label: 'To-dos' },
];

const INITIAL_INCLUDED = { plan: true, exams: true, todos: true };

function buildFeedPath(included) {
  const keys = INCLUDE_OPTIONS.map((o) => o.key).filter((key) => included[key]);
  if (keys.length === INCLUDE_OPTIONS.length) return '/calendar/studyos.ics';
  return `/calendar/studyos.ics?include=${keys.join(',')}`;
}

function resolveAbsoluteUrl(path) {
  if (/^https?:\/\//.test(API_BASE)) return `${API_BASE}${path}`;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${API_BASE}${path}`;
}

function appendDownloadParam(path) {
  return path.includes('?') ? `${path}&download=1` : `${path}?download=1`;
}

export default function CalendarSettings() {
  const [included, setIncluded] = useState(INITIAL_INCLUDED);
  const [downloading, setDownloading] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState(null);

  const selectedCount = INCLUDE_OPTIONS.filter((o) => included[o.key]).length;
  const noneSelected = selectedCount === 0;
  const feedPath = buildFeedPath(included);
  const feedUrl = resolveAbsoluteUrl(feedPath);

  function toggleInclude(key) {
    setIncluded((current) => ({ ...current, [key]: !current[key] }));
    setStatus('');
    setError(null);
  }

  async function handleCopy() {
    setStatus('');
    setError(null);
    try {
      await navigator.clipboard.writeText(feedUrl);
      setStatus('Address copied.');
    } catch {
      setError('Your browser did not allow copying. Select the address and copy it yourself.');
    }
  }

  async function handleDownload() {
    setDownloading(true);
    setStatus('');
    setError(null);
    try {
      const res = await fetch(`${API_BASE}${appendDownloadParam(feedPath)}`).catch(() => {
        throw new Error("Can't reach StudyOS. Check that it is running, then try again.");
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to download the calendar file.');
      }
      const text = await res.text();
      const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'studyos.ics';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url));
      setStatus('Calendar file downloaded.');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="card settings-card">
      <h2 className="settings-row-title">Calendar feed</h2>
      <p className="settings-row-desc calendar-feed__desc">
        Subscribe from a calendar app on this computer, such as Apple Calendar or Outlook. Google
        Calendar cannot reach a local address, so download the file and import it instead.
      </p>

      <fieldset className="calendar-feed__includes">
        <legend className="calendar-feed__legend">What to include</legend>
        <div className="calendar-feed__choices">
          {INCLUDE_OPTIONS.map((option) => (
            <label className="choice" key={option.key}>
              <input
                type="checkbox"
                checked={included[option.key]}
                onChange={() => toggleInclude(option.key)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="calendar-feed__box">
        <code className="calendar-feed__url" aria-label="Calendar feed address">
          {feedUrl}
        </code>
        <div className="calendar-feed__actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={noneSelected || downloading}
            onClick={handleCopy}
          >
            Copy address
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={noneSelected || downloading}
            onClick={handleDownload}
          >
            {downloading ? 'Downloading…' : 'Download .ics'}
          </button>
        </div>
      </div>

      {noneSelected && (
        <p className="settings-row-desc" role="status">
          Choose at least one item to include.
        </p>
      )}
      {status && (
        <p className="success calendar-feed__feedback" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="error calendar-feed__feedback" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
