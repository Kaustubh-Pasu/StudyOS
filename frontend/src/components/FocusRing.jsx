// A large ring around the time, filled from 0 to 1. It scales with the screen, unlike
// ProgressRing, which has a fixed size.
export default function FocusRing({ progress, children }) {
  return (
    <div className="focus-ring">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle className="focus-ring__track" cx="100" cy="100" r="94" />
        {progress > 0 && (
          <circle
            className="focus-ring__value"
            cx="100"
            cy="100"
            r="94"
            pathLength="1"
            strokeDasharray={`${progress} 1`}
            transform="rotate(-90 100 100)"
          />
        )}
      </svg>
      <div className="focus-ring__label">{children}</div>
    </div>
  );
}
