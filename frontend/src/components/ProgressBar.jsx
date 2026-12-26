// `value` is a percentage.
export default function ProgressBar({ value, label }) {
  return (
    <div
      className="progress-bar"
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div
        className={`progress-bar__fill${value === 100 ? ' progress-bar__fill--done' : ''}`}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}
