import { warningLines } from '../lib/warnings';
import Icon from './Icon';
import ReplanButton from './ReplanButton';

// Banner for assessments whose work won't fit in the plan. Renders nothing when
// there is nothing to warn about. With `onReplanned`, a warning that planning again would
// solve gets a button for that. Any other gets a Reschedule button with `onReschedule`.
export default function PlanWarning({ warnings, onReschedule, onReplanned }) {
  const lines = warningLines(warnings);
  if (!lines) return null;
  const canReplan = onReplanned && warnings.fix?.action === 'reschedule';

  return (
    <div className="notice notice--warn" role="status">
      <Icon name="alert" />
      <div className="notice__text">
        {lines.items.map(({ key, text }) => (
          <p className="notice__title" key={key}>{text}</p>
        ))}
        <p>{lines.advice}</p>
      </div>
      {canReplan && <ReplanButton onReplanned={onReplanned} />}
      {!canReplan && onReschedule && (
        <button type="button" className="btn-secondary" onClick={onReschedule}>
          Reschedule
        </button>
      )}
    </div>
  );
}
