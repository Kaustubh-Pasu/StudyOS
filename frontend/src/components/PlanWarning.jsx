import { warningLines } from '../lib/warnings';
import Icon from './Icon';

// Banner for assessments whose work won't fit in the plan. Renders nothing when
// there is nothing to warn about. Pass `onReschedule` to offer a Reschedule button.
export default function PlanWarning({ warnings, onReschedule }) {
  const lines = warningLines(warnings);
  if (!lines) return null;

  return (
    <div className="notice notice--warn" role="status">
      <Icon name="alert" />
      <div className="notice__text">
        {lines.items.map(({ key, text }) => (
          <p className="notice__title" key={key}>{text}</p>
        ))}
        <p>{lines.advice}</p>
      </div>
      {onReschedule && (
        <button type="button" className="btn-secondary" onClick={onReschedule}>
          Reschedule
        </button>
      )}
    </div>
  );
}
