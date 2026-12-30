import { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../lib/api';
import { shortDate } from '../lib/dashboard';
import { localToday } from '../lib/today';
import ChatThread from './ChatThread';
import Icon from './Icon';
import PlanWarning from './PlanWarning';
import ReplanButton from './ReplanButton';
import Suggestions from './Suggestions';

// Common reasons to reschedule, sent as they are.
const SUGGESTIONS = ['I missed the last few days', 'I can study an hour more each day', 'I need a lighter week'];

export default function RescheduleModal({ open, onClose, onRescheduled }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [diff, setDiff] = useState(null);
  const [warnings, setWarnings] = useState(null);
  const dialogRef = useRef(null);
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

  // Keyboard focus moves into the window and back to the button that opened it.
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    dialogRef.current.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [open]);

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

    if (data.diff) {
      setDiff(data.diff);
      setWarnings(data.warnings ?? null);
      onRescheduled();
    }
  }

  // Without an AI provider there is no chat, but the plan can still be spread out again.
  const chatFailed = Boolean(error) && messages.length === 0;

  function handleReplanned() {
    onRescheduled();
    onClose();
  }

  if (!open) return null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Reschedule Assistant"
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="modal-header">
          <h2>Reschedule Assistant</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>

        {!chatFailed && <ChatThread messages={messages} loading={loading} />}
        {error && <p className="error" role="alert">{error}</p>}
        {chatFailed && (
          <div className="modal__fallback">
            <p>You can still spread your unfinished topics over the days ahead, without the chat.</p>
            <ReplanButton onReplanned={handleReplanned} />
          </div>
        )}

        {diff ? (
          <div className="modal-foot">
            <p className="diff-summary" role="status">
              <Icon name="check" />
              Schedule updated: {diff.newTotal} tasks
              {diff.newRange ? ` from ${shortDate(diff.newRange.start)} to ${shortDate(diff.newRange.end)}` : ''}.
            </p>
            <PlanWarning warnings={warnings} />
            <button type="button" className="btn-primary" onClick={onClose}>Done</button>
          </div>
        ) : (
          <div className="modal-foot">
            {messages.length > 0 && messages.length <= 2 && !loading && (
              <Suggestions texts={SUGGESTIONS} onPick={send} />
            )}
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
          </div>
        )}
      </div>
    </div>
  );
}
