import { useEffect, useRef, useState } from 'react';
import { requestJSON } from '../lib/api';
import { useCourseStyle } from '../lib/courseColor';
import { pluralize } from '../lib/format';
import { describePace, studyTime } from '../lib/insights';
import { SESSION_SAVED } from '../lib/focusTimer';
import { localToday, useToday } from '../lib/today';
import { PLAN_CHANGED } from '../lib/useSchedule';
import EmptyState from './EmptyState';
import Icon from './Icon';
import InsightActivity from './InsightActivity';
import { InsightRecall, InsightTopics } from './InsightRecall';
import ProgressBar from './ProgressBar';

function WeekSummary({ week, streak }) {
  return (
    <section className="hero insight-week" aria-labelledby="insight-week-title">
      <div>
        <h2 id="insight-week-title">This week</h2>
        <p className="insight-week__time">{studyTime(week.seconds)}</p>
        <p className="hero__date">
          {week.previousSeconds || week.seconds
            ? `${studyTime(week.previousSeconds)} last week`
            : 'Use the focus timer to track study time.'}
        </p>
      </div>
      <div className="insight-week__facts">
        <p><strong>{week.topics}</strong> Topics finished</p>
        <p><strong>{week.reviews}</strong> Reviews</p>
        <p>
          <strong><Icon name="flame" />{pluralize(streak.current, 'day')}</strong>{' '}
          Streak · Best {pluralize(streak.best, 'day')}
        </p>
      </div>
    </section>
  );
}

function CourseTime({ courses, pace }) {
  const courseStyle = useCourseStyle();
  const total = courses.reduce((sum, course) => sum + course.seconds, 0);
  return (
    <section className="card insight-courses" aria-labelledby="insight-courses-title">
      <div className="card__head">
        <h2 id="insight-courses-title">Time by course</h2>
        {total > 0 && <span>{studyTime(total)} all time</span>}
      </div>
      {!courses.length ? (
        <EmptyState inline icon="courses" title="No courses yet" body="Add a course to see its study time and finished topics here." />
      ) : (
        <>
          {!total && <p className="insight-note">Start a timer on a topic to see how your time splits between courses.</p>}
          <ul>
            {courses.map(({ courseId, courseName, seconds, topicsDone, topicsTotal }) => {
              const share = total ? Math.round(seconds / total * 100) : 0;
              return (
                <li key={courseId} style={courseStyle(courseId)} tabIndex={total ? 0 : undefined}>
                  <div className="insight-courses__row">
                    <span className="course-dot" />
                    <strong>{courseName}</strong>
                    <span>{studyTime(seconds)}</span>
                  </div>
                  {total > 0 && <ProgressBar value={share} label={`${courseName} share of course time`} />}
                  <p className="insight-note">
                    {topicsTotal ? `${topicsDone} of ${pluralize(topicsTotal, 'topic')} finished` : 'No topics yet'}
                    {total > 0 && <span> · {share}% of course time</span>}
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="insight-pace">
            <Icon name="today" />
            <p>{describePace(pace)}</p>
          </div>
        </>
      )}
    </section>
  );
}

function LoadingInsights() {
  return (
    <div role="status" className="skeleton-stack insight-loading">
      <span className="sr-only">Loading study progress…</span>
      <div className="skeleton" />
      <div className="skeleton" />
    </div>
  );
}

export default function InsightsPanel({ onOpenTopic }) {
  const today = useToday();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const request = useRef(null);

  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setError(null);
    try {
      const result = await requestJSON(`/insights?today=${localToday()}`, { signal }, 'Failed to load study progress.');
      if (!signal.aborted) setData(result);
    } catch (err) {
      if (!signal.aborted) setError(err.message);
    }
  }

  useEffect(() => {
    load();
    // A focus session can finish while Progress is open.
    window.addEventListener(PLAN_CHANGED, load);
    window.addEventListener(SESSION_SAVED, load);
    window.addEventListener('focus', load);
    return () => {
      request.current?.abort();
      window.removeEventListener(PLAN_CHANGED, load);
      window.removeEventListener(SESSION_SAVED, load);
      window.removeEventListener('focus', load);
    };
  }, [today]);

  return (
    <div className="insights">
      {error && (
        <div className="notice notice--warn" role="alert">
          <Icon name="alert" />
          <div className="notice__text">
            <p className="notice__title">{data ? 'Showing your last saved progress' : 'Couldn’t load your progress'}</p>
            <p>{error}</p>
          </div>
          <button type="button" className="btn-secondary" onClick={load}>Try again</button>
        </div>
      )}
      {!data && !error && <LoadingInsights />}
      {data && (
        <>
          <WeekSummary week={data.week} streak={data.streak} />
          <InsightActivity days={data.days} />
          <div className="insights__columns">
            <CourseTime courses={data.courses} pace={data.pace} />
            <InsightRecall recall={data.recall} />
          </div>
          <InsightTopics topics={data.weakest} reviews={data.recall.reviews} onOpenTopic={onOpenTopic} />
        </>
      )}
    </div>
  );
}
