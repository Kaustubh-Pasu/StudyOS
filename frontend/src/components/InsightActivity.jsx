import { memo, useRef, useState } from 'react';
import { dateWithYear, shortDate, weekdayShort } from '../lib/dashboard';
import { activityLevel, moveDay, studyTime } from '../lib/insights';
import { pluralize } from '../lib/format';

function dayDetail(day, today) {
  const date = day.date === today ? 'Today' : weekdayShort(day.date);
  const label = `${date}, ${dateWithYear(day.date, today)}`;
  if (!activityLevel(day)) return `${label} · No study recorded`;
  return [label, studyTime(day.seconds), pluralize(day.topics, 'topic'), pluralize(day.reviews, 'review')].join(' · ');
}

// Moving between days only changes the chart's detail, not the history.
const ActivityTable = memo(function ActivityTable({ days }) {
  return (
    <table>
      <caption>Daily activity for the last 26 weeks</caption>
      <thead>
        <tr><th>Date</th><th>Study time</th><th>Topics finished</th><th>Reviews</th></tr>
      </thead>
      <tbody>
        {days.map((day) => (
          <tr key={day.date}>
            <th scope="row">{day.date}</th>
            <td>{studyTime(day.seconds)}</td>
            <td>{day.topics}</td>
            <td>{day.reviews}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
});

const HALF = 13 * 7;

export default function InsightActivity({ days }) {
  const today = days.at(-1)?.date;
  const [selected, setSelected] = useState(days.length - 1);
  const [hovered, setHovered] = useState(null);
  const cells = useRef([]);
  const active = days.filter(activityLevel).length;
  const shown = hovered ?? selected;

  // The whole calendar takes one Tab stop. Each cell also works by touch.
  function navigate(event, index) {
    const next = moveDay(index, event.key, days.length);
    if (next === null) return;
    event.preventDefault();
    cells.current[next].focus();
  }

  function select(index) {
    setHovered(null);
    setSelected(index);
  }

  // Two halves share a weekday axis until the screen is too narrow for 26 columns.
  function half(start) {
    const dates = days.slice(start, start + HALF);
    return (
      <div className="insight-map__half">
        <div className="insight-map__axis" aria-hidden="true">
          {dates.slice(0, 7).map(({ date }) => <span key={date}>{weekdayShort(date)}</span>)}
        </div>
        <div className="insight-map__dates" aria-hidden="true">
          {[0, 5, 10].map((week) => (
            <span key={week}>{shortDate(dates[week * 7].date)}</span>
          ))}
        </div>
        <div className="insight-map__cells">
          {dates.map((day, offset) => {
            const index = start + offset;
            return (
              <button
                key={day.date}
                type="button"
                className={`insight-mark insight-mark--${activityLevel(day)}`}
                ref={(cell) => { cells.current[index] = cell; }}
                tabIndex={index === selected ? 0 : -1}
                aria-pressed={index === selected}
                aria-label={dayDetail(day, today)}
                onMouseEnter={() => setHovered(index)}
                onFocus={() => select(index)}
                onClick={() => select(index)}
                onKeyDown={(event) => navigate(event, index)}
              />
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <section className="card" aria-labelledby="activity-title">
      <div className="card__head">
        <h2 id="activity-title">Study days</h2>
        <span>{pluralize(active, 'day')} in 26 weeks</span>
      </div>
      {active ? (
        <>
          <div
            className="insight-map"
            role="group"
            aria-label="Daily activity. Use up and down for days, left and right for weeks."
            onMouseLeave={() => setHovered(null)}
          >
            {half(0)}
            {half(HALF)}
          </div>
          <div className="insight-map__foot">
            <p>{dayDetail(days[shown], today)}</p>
            <div className="insight-map__key" aria-hidden="true">
              Less
              {[0, 1, 2, 3, 4].map((level) => <i key={level} className={`insight-mark insight-mark--${level}`} />)}
              More
            </div>
          </div>
          <div className="sr-only"><ActivityTable days={days} /></div>
        </>
      ) : (
        <p className="insight-note">
          Save a focus session, finish a topic or review a card to mark your first day here.
          Days off in your plan won’t break your streak.
        </p>
      )}
    </section>
  );
}
