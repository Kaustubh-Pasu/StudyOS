import { useState } from 'react';
import { useCourseStyle } from '../lib/courseColor';
import { shortDate, weekdayShort } from '../lib/dashboard';
import { pluralize } from '../lib/format';
import Icon from './Icon';

function dueLabel({ date, count }, today) {
  const day = date === today ? 'Today' : weekdayShort(date);
  return `${day}, ${shortDate(date)} · ${pluralize(count, 'card')} due`;
}

function RecallLoad({ days }) {
  const [selected, setSelected] = useState(0);
  const [hovered, setHovered] = useState(null);
  const total = days.reduce((sum, day) => sum + day.count, 0);
  if (!total) return <p className="insight-note">No cards due in the next 7 days.</p>;

  const most = Math.max(...days.map((day) => day.count));
  const today = days[0].date;
  return (
    <div className="insight-load">
      <div className="card__head">
        <h3>Next 7 days</h3>
        <span>{pluralize(total, 'card')}</span>
      </div>
      <ol className="week" onMouseLeave={() => setHovered(null)}>
        {days.map((day, index) => (
          <li key={day.date}>
            <button
              type="button"
              className="week__day"
              aria-label={dueLabel(day, today)}
              aria-pressed={selected === index}
              onMouseEnter={() => setHovered(index)}
              onFocus={() => { setHovered(null); setSelected(index); }}
              onClick={() => setSelected(index)}
            >
              <span className="week__bar">
                {day.count > 0 && <i style={{ height: `${day.count / most * 100}%` }} />}
              </span>
              <span className="week__label">{index === 0 ? 'Today' : weekdayShort(day.date)}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="insight-note">{dueLabel(days[hovered ?? selected], today)}</p>
    </div>
  );
}

export function InsightRecall({ recall }) {
  const { remembered, reviews, due7 } = recall;
  return (
    <section className="card" aria-labelledby="insight-recall-title">
      <div className="card__head">
        <h2 id="insight-recall-title">Recall</h2>
        <span>{pluralize(reviews, 'review')}</span>
      </div>
      {remembered === null ? (
        <p className="insight-note">Review a card to see how much you remember.</p>
      ) : (
        <>
          <p className="insight-rate"><strong>{Math.round(remembered * 100)}%</strong> remembered</p>
          <p className="insight-note">Every rating except “Again” counts as remembered.</p>
        </>
      )}
      <RecallLoad days={due7} />
    </section>
  );
}

export function InsightTopics({ topics, reviews, onOpenTopic }) {
  const courseStyle = useCourseStyle();
  return (
    <section className="card" aria-labelledby="insight-topics-title">
      <div className="card__head">
        <h2 id="insight-topics-title">Topics to look at again</h2>
      </div>
      {topics.length ? (
        <ul className="insight-topics">
          {topics.map(({ conceptId, conceptName, courseId, courseName, lapses }) => (
            <li key={conceptId} style={courseStyle(courseId)}>
              <button
                type="button"
                aria-label={`Open ${conceptName} in ${courseName}. Missed ${pluralize(lapses, 'time')}.`}
                onClick={() => onOpenTopic(conceptId)}
              >
                <span className="course-dot" />
                <span>
                  <strong>{conceptName}</strong>
                  <span className="insight-note">{courseName}</span>
                </span>
                <span className="badge">Missed {pluralize(lapses, 'time')}</span>
                <Icon name="right" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="insight-note">
          {reviews ? 'No misses so far. ' : ''}
          Choose “Again” in recall and the topic will appear here for another look.
        </p>
      )}
    </section>
  );
}
