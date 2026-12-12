import { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../lib/api';
import { localToday } from '../lib/today';
import PlanWarning from './PlanWarning';

export default function RescheduleModal({ open, onClose, onRescheduled }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [diff, setDiff] = useState(null);
  const [warnings, setWarnings] = useState(null);
  const bottomRef = useRef(null);
  const didSeedRef = useRef(false);
  const msgIdRef = useRef(0);

  // Seed the conversation when the modal opens for the first time.
  useEffect(() => {
    if (!open || didSeedRef.current) return;
    didSeedRef.current = true;
    const seedContent = "I'd like to adjust my study schedule.";
    const seedMsg = { role: 'user', content: seedContent, id: msgIdRef.current++ };
    sendMessages([{ role: 'user', content: seedContent }]).then((data) => {
      if (!data) return;
      setMessages([
        seedMsg,
        { role: 'model', content: data.message, id: msgIdRef.current++ },
      ]);
    });
  }, [open]);

  // Reset all state when the modal closes so it starts fresh next time.
  useEffect(() => {
    if (!open) {
      setMessages([]);
      setInput('');
      setError(null);
      setDiff(null);
      setWarnings(null);
      didSeedRef.current = false;
      msgIdRef.current = 0;
    }
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendMessages(msgs) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: msgs.map(({ role, content }) => ({ role, content })),
          mode: 'reschedule',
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

    if (data.diff) {
      setDiff(data.diff);
      setWarnings(data.warnings ?? null);
      onRescheduled();
    }
  }

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Reschedule Assistant"
    >
      <div className="modal">
        <div className="modal-header">
          <h2>Reschedule Assistant</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="chat-thread modal-chat-thread" role="log" aria-live="polite">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`chat-bubble ${
                m.role === 'user' ? 'chat-bubble--user' : 'chat-bubble--bot'
              }`}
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
          <p className="error" role="alert" style={{ margin: '0 1.25rem 0.5rem' }}>
            {error}
          </p>
        )}

        {diff ? (
          <>
            <div className="diff-summary">
              Schedule updated — {diff.newTotal} tasks
              {diff.newRange
                ? ` scheduled from ${diff.newRange.start} to ${diff.newRange.end}`
                : ''}
              .
            </div>
            <PlanWarning warnings={warnings} />
          </>
        ) : (
          <form onSubmit={handleSend} className="chat-form modal-chat-form">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type your reply…"
              aria-label="Message"
              disabled={loading}
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={loading || !input.trim()}
            >
              Send
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
