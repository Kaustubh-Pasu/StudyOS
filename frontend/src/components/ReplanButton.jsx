import { useState } from 'react';
import { sendJSON } from '../lib/api';
import { localToday } from '../lib/today';

// Plans all unfinished work again from today, with the saved days and hours. Needs no AI.
export default function ReplanButton({ onReplanned }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function replan() {
    setBusy(true);
    setError(null);
    try {
      await sendJSON('/schedule/generate', 'POST', { today: localToday() }, 'Failed to replan. Try again.');
      onReplanned();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn-secondary" disabled={busy} onClick={replan}>
        {busy ? 'Replanning…' : 'Replan from today'}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
