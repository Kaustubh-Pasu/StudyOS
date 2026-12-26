import { dateWithYear, dayLabel } from '../lib/dashboard';
import { useCourseStyle } from '../lib/courseColor';

const STEPS = 48;

// How high the path is at a moment of the semester, both as fractions. It starts almost
// flat and climbs towards the finals.
const heightAt = (x) => 0.1 + 0.78 * x ** 1.7;

function pathTo(end) {
  const points = Array.from({ length: STEPS + 1 }, (_, i) => (i / STEPS) * end);
  return points.map((x, i) => `${i === 0 ? 'M' : 'L'}${x * 100} ${(1 - heightAt(x)) * 100}`).join('');
}

const position = (x) => ({ left: `${x * 100}%`, bottom: `${heightAt(x) * 100}%` });

// The whole semester as a climb: where today is, and every quiz and exam on the way.
// `span` comes from semesterSpan in lib/dashboard.js.
export default function SemesterPath({ span, todayStr }) {
  const courseStyle = useCourseStyle();
  const describe = ({ course, type, description, date, days }) =>
    `${course}: ${description || type || 'assessment'}, ${dateWithYear(date, todayStr)}` +
    (days >= 0 ? ` (${dayLabel(days, { capitalize: false })})` : ' (past)');

  return (
    <figure className="path">
      <figcaption className="sr-only">Your semester, with every quiz and exam</figcaption>
      <div className="path__plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="path__ahead" d={pathTo(1)} />
          <path className="path__done" d={pathTo(span.today)} />
        </svg>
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
        {span.months.map(({ label, at }) => <span key={at} style={{ left: `${at * 100}%` }}>{label}</span>)}
      </div>
    </figure>
  );
}
