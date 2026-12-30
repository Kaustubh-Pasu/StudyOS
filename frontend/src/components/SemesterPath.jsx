import { dateWithYear, dayLabel } from '../lib/dashboard';
import { useCourseStyle } from '../lib/courseColor';

const position = (at) => ({ left: `${at * 100}%` });

// The whole semester as a line: where today is, and every quiz and exam on it.
// `span` comes from semesterSpan in lib/dashboard.js.
export default function SemesterPath({ span, todayStr }) {
  const courseStyle = useCourseStyle();
  const describe = ({ course, type, description, date, days }) =>
    `${course}: ${description || type || 'assessment'}, ${dateWithYear(date, todayStr)}` +
    (days >= 0 ? ` (${dayLabel(days, { capitalize: false })})` : ' (past)');

  return (
    <figure className="path">
      <figcaption>Your semester<span className="sr-only">, with every quiz and exam</span></figcaption>
      <div className="path__plot">
        <span className="path__done" style={{ width: `${span.today * 100}%` }} aria-hidden="true" />
        <ul>
          {span.assessments.map((a, i) => (
            <li
              key={i}
              className={`path__stop${a.days < 0 ? ' path__stop--past' : ''}`}
              style={{ ...position(a.at), ...courseStyle(a.courseId) }}
              data-tip={describe(a)}
            >
              <span className="sr-only">{describe(a)}</span>
            </li>
          ))}
        </ul>
        <span className="path__today" style={position(span.today)} aria-hidden="true" />
      </div>
      <div className="path__months" aria-hidden="true">
        {span.months.map(({ label, at }) => <span key={at} style={position(at)}>{label}</span>)}
      </div>
    </figure>
  );
}
