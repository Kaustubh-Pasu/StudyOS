import { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../lib/api';
import { localToday } from '../lib/today';
import ChatThread from './ChatThread';
import Suggestions from './Suggestions';
import WizardSteps from './WizardSteps';

const SUGGESTIONS = ['Weekdays, 2 hours a day', 'Every day, 1 hour', 'Monday, Wednesday and Friday, 3 hours'];
const MODES = { 'on-pace': 'On pace', ahead: 'Ahead' };

// `courses` name the courses whose pace is set. `courseData` is the one just added, if any.
export default function SetupChat({ courseData, courses = [], revisiting, onComplete }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [preferences, setPreferences] = useState(null);
  const didSeedRef = useRef(false);
  const msgIdRef = useRef(0);

  // Intentionally run once on mount — revisiting/courseData are stable for the
  // component's lifetime; it unmounts when the view changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (didSeedRef.current) return;
    didSeedRef.current = true;

    const seedContent = revisiting
      ? `I'd like to review and update my existing study preferences${courseData ? ` for ${courseData.name}` : ''}.`
      : `Let's set up my study preferences${courseData ? ` for ${courseData.name}` : ''}.`;

    const seedMsg = { role: 'user', content: seedContent, id: msgIdRef.current++ };
    sendMessages([{ role: 'user', content: seedContent }]).then((data) => {
      if (!data) return;
      setMessages([
        seedMsg,
        { role: 'model', content: data.message, id: msgIdRef.current++ },
      ]);
      if (data.preferences) setPreferences(data.preferences);
    });
  }, []);

  async function sendMessages(msgs) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: msgs.map(({ role, content }) => ({ role, content })),
          course: courseData ? { id: courseData.courseId, name: courseData.name } : null,
          today: localToday(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chat failed.');
      return data;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function send(text) {
    if (!text.trim() || loading) return;

    const userMsg = { role: 'user', content: text.trim(), id: msgIdRef.current++ };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput('');

    const data = await sendMessages(newMessages);
    if (!data) return;

    setMessages((prev) => [
      ...prev,
      { role: 'model', content: data.message, id: msgIdRef.current++ },
    ]);
    if (data.preferences) setPreferences(data.preferences);
  }

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/schedule/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ today: localToday() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Schedule generation failed.');
      }
      onComplete();
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="screen screen--narrow">
      {courseData && !revisiting && <WizardSteps current={3} />}
      <h1>Study Setup</h1>
      {courseData && (
        <p className="subtitle">
          Setting up your study plan for <strong>{courseData.name}</strong>.
        </p>
      )}

      <ChatThread messages={messages} loading={loading} />

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {preferences && (
        <div className="prefs-summary">
          <h2>Setup Complete</h2>
          <ul>
            <li>
              <strong>Study days:</strong> {preferences.availableDays.join(', ')}
            </li>
            <li>
              <strong>Daily hours:</strong> {preferences.dailyHours}
            </li>
            {Object.entries(preferences.courseModes).map(([id, mode]) => {
              const name = courses.find((course) => course.id === id)?.name ?? courseData?.name;
              return (
                <li key={id}>
                  <strong>{name}:</strong> {MODES[mode] ?? mode}
                </li>
              );
            })}
          </ul>
          <button
            className="btn-primary"
            onClick={handleGenerate}
            disabled={generating}
          >
            {generating ? 'Generating…' : 'Generate Schedule'}
          </button>
        </div>
      )}

      {!preferences && messages.length === 2 && !loading && (
        <Suggestions texts={SUGGESTIONS} onPick={send} />
      )}
      {!preferences && (
        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your reply…"
            aria-label="Message"
            disabled={loading}
          />
          <button type="submit" className="btn-primary" disabled={loading || !input.trim()}>
            Send
          </button>
        </form>
      )}
    </div>
  );
}
