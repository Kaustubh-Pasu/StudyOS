import { useEffect } from 'react';
import { formatMinutes } from '../lib/format';
import { useRecallQueue } from '../lib/recall';
import Icon from './Icon';

export default function RecallPrompt({ onOpen }) {
  const { queue, error, reload } = useRecallQueue(1);

  useEffect(() => {
    window.addEventListener('studyos:plan-changed', reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener('studyos:plan-changed', reload);
      window.removeEventListener('focus', reload);
    };
  }, [reload]);

  if (error) {
    return (
      <div className="notice" aria-live="polite">
        <p className="notice__text">Could not check recall.</p>
        <button type="button" className="btn-secondary btn-secondary--small" onClick={reload}>Try again</button>
      </div>
    );
  }
  if (!queue?.due) return null;

  return (
    <button type="button" className="recall-prompt card" onClick={onOpen}>
      <Icon name="recall" />
      <span><strong>{queue.due} to recall</strong> · about {formatMinutes(Math.ceil(queue.due / 2))}</span>
      <Icon name="right" />
    </button>
  );
}
