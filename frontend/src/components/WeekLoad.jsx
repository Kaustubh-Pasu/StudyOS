import { shortDate, weekdayShort } from '../lib/dashboard';
import { formatMinutes } from '../lib/format';
import { useCourseStyle } from '../lib/courseColor';

// How much is planned for each of the next days, by course. `days` comes from dailyLoad in
// lib/dashboard.js, and starts with today.
export default function WeekLoad({ days }) {
  const courseStyle = useCourseStyle();
  const most = Math.max(...days.map((day) => day.minutes), 1);
  const total = days.reduce((sum, day) => sum + day.minutes, 0);
  const courses = new Map(days.flatMap((day) => day.courses).map((c) => [c.courseId, c.courseName]));

  return (
    <section className="card" aria-labelledby="week-title">
      <div className="card__head">
        <h2 id="week-title">Next 7 days</h2>
        <span>{formatMinutes(total)}</span>
      </div>
      <ol className="week">
        {days.map(({ date, minutes, courses: parts }, i) => (
          <li key={date} className={i === 0 ? 'week__day week__day--today' : 'week__day'}>
            <span
              className="week__bar"
              data-tip={[
                `${shortDate(date)}: ${minutes > 0 ? formatMinutes(minutes) : 'free'}`,
                ...parts.map((c) => `${c.courseName}, ${formatMinutes(c.minutes)}`),
              ].join('\n')}
            >
              {parts.map((c) => (
                <i
                  key={c.courseId}
                  style={{ ...courseStyle(c.courseId), height: `${(c.minutes / most) * 100}%` }}
                />
              ))}
            </span>
            <span className="week__label">
              <span aria-hidden="true">{weekdayShort(date)}</span>
              <span className="sr-only">
                {shortDate(date)}: {minutes > 0 ? formatMinutes(minutes) : 'nothing planned'}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <ul className="legend">
        {[...courses].map(([id, name]) => (
          <li key={id} style={courseStyle(id)}><span className="course-dot" />{name}</li>
        ))}
      </ul>
    </section>
  );
}
