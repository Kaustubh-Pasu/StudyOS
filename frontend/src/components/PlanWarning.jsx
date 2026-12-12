import { warningLines } from '../lib/warnings';

// Banner for assessments whose work won't fit in the plan. Renders nothing when
// there is nothing to warn about. Pass `onReschedule` to offer a Reschedule button.
export default function PlanWarning({ warnings, onReschedule }) {
  const lines = warningLines(warnings);
  if (!lines) return null;

  return (
    <div className="plan-warning" role="status">
      <div className="plan-warning__text">
        {lines.items.map(({ key, text }) => (
          <p className="plan-warning__item" key={key}>{text}</p>
        ))}
        <p className="plan-warning__advice">{lines.advice}</p>
      </div>
      {onReschedule && (
        <button className="btn-secondary" onClick={onReschedule}>
          Reschedule
        </button>
      )}
    </div>
  );
}
