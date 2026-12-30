import { dayLabel } from '../lib/dashboard';
import { useCourseStyle } from '../lib/courseColor';

const SHOWN = 4;
const SOON = 3; // days

// The next quizzes, exams and deadlines. `assessments` are soonest first.
export default function ComingUp({ assessments }) {
  const courseStyle = useCourseStyle();
  if (assessments.length === 0) return null;
  return (
    <section className="card" aria-labelledby="coming-title">
      <div className="card__head">
        <h2 id="coming-title">Coming up</h2>
      </div>
      <ul className="coming">
        {assessments.slice(0, SHOWN).map(({ course, courseId, type, description, date, days }, i) => {
          const [, month, day] = date.split('-');
          const monthName = new Date(2000, Number(month) - 1).toLocaleString('en-US', { month: 'short' });
          return (
            <li key={i} style={courseStyle(courseId)}>
              <span className="coming__date"><b>{Number(day)}</b>{monthName}</span>
              <span className="coming__text">
                <span className="coming__name">{description || type || 'Assessment'}</span>
                <span className="coming__course">{course}</span>
              </span>
              <span className={`badge${days <= SOON ? ' badge--warn' : ''}`}>{dayLabel(days)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
