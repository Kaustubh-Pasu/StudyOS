import { useState, useEffect, useRef } from 'react';

export default function SetupChat({ courseData, revisiting, onComplete }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [preferences, setPreferences] = useState(null);
  const [scheduleMsg, setScheduleMsg] = useState(null);
  const bottomRef = useRef(null);
  const didSeedRef = useRef(false);
  const msgIdRef = useRef(0);
  const scheduleTimerRef = useRef(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  // Intentionally run once on mount — revisiting/courseData are read from the
  // initial render only; the component unmounts when the view changes.
  useEffect(() => {
    if (didSeedRef.current) return;
    didSeedRef.current = true;

    const seedContent = revisiting
      ? `I'd like to review and update my existing study preferences${courseData ? ` for ${courseData.name}` : ''}.`
      : `Let's set up my study preferences${courseData ? ` for ${courseData.name}` : ''}.`;

    sendMessages([{ role: 'user', content: seedContent }]).then((data) => {
      if (!data) return;
      setMessages([{ role: 'model', content: data.message, id: msgIdRef.current++ }]);
      if (data.preferences) setPreferences(data.preferences);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current);
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendMessages(msgs) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: msgs.map(({ role, content }) => ({ role, content })),
          course: courseData ? { id: courseData.courseId, name: courseData.name } : null,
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

  async function handleSend(e) {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMsg = { role: 'user', content: input.trim(), id: msgIdRef.current++ };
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
    try {
      const res = await fetch('/schedule/generate', { method: 'POST' });
      // 501 is expected until Feature 4 is built; any other non-ok status is unexpected.
      if (!res.ok && res.status !== 501) console.warn('Schedule generate returned', res.status);
    } catch (err) {
      console.warn('Schedule generate (placeholder):', err);
    }
    setScheduleMsg('Schedule generation coming soon — check back after Feature 4 is built.');
    scheduleTimerRef.current = setTimeout(() => onComplete(), 2000);
  }

  return (
    <div className="screen">
      <h1>Study Setup</h1>
      {courseData && (
        <p className="subtitle">
          Setting up your study plan for <strong>{courseData.name}</strong>.
        </p>
      )}

      <div className="chat-thread" role="log" aria-live="polite">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`chat-bubble ${m.role === 'user' ? 'chat-bubble--user' : 'chat-bubble--bot'}`}
          >
            {m.content}
          </div>
        ))}
        {loading && (
          <div
            className="chat-bubble chat-bubble--bot chat-bubble--loading"
            aria-label="Assistant is typing"
          >
            …
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <p className="error" role="alert" style={{ marginTop: '0.75rem' }}>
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
              const label = courseData?.courseId === id ? courseData.name : id;
              return (
                <li key={id}>
                  <strong>{label}:</strong> {mode}
                </li>
              );
            })}
          </ul>
          {scheduleMsg ? (
            <p className="subtitle" style={{ marginTop: '0.75rem' }}>{scheduleMsg}</p>
          ) : (
            <button className="btn-primary" style={{ marginTop: '1rem' }} onClick={handleGenerate}>
              Generate Schedule
            </button>
          )}
        </div>
      )}

      {!preferences && (
        <form onSubmit={handleSend} className="chat-form">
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
