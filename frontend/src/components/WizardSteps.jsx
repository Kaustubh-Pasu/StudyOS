const STEPS = ['Add material', 'Review', 'Study time'];

// Where the student is while adding a course. `current` counts from 1.
export default function WizardSteps({ current }) {
  return (
    <ol className="wizard-steps" aria-label="Adding a course">
      {STEPS.map((name, i) => (
        <li
          key={name}
          className={`wizard-step${i + 1 < current ? ' wizard-step--done' : ''}`}
          aria-current={i + 1 === current ? 'step' : undefined}
        >
          {name}
        </li>
      ))}
    </ol>
  );
}
