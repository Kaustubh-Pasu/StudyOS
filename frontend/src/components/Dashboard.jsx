import { useState, useEffect, useRef } from 'react';
import { API_BASE, requestJSON } from '../lib/api';
import {
  countOverdue,
  dailyLoad,
  dayLabel,
  nextStudyDay,
  perCourseProgress,
  semesterSpan,
  shiftDate,
  shortDate,
  upcomingAssessments,
  weekdayShort,
} from '../lib/dashboard';
import { useCourseStyle } from '../lib/courseColor';
import { SESSION_SAVED, useFocus } from '../lib/focusTimer';
import { formatMinutes, pluralize } from '../lib/format';
import { localToday, useToday } from '../lib/today';
import { PLAN_CHANGED, useSchedule } from '../lib/useSchedule';
import ComingUp from './ComingUp';
import EmptyState from './EmptyState';
import Icon from './Icon';
import PlanWarning from './PlanWarning';
import ProgressBar from './ProgressBar';
import ProgressRing from './ProgressRing';
import RecallPrompt from './RecallPrompt';
import ReplanButton from './ReplanButton';
import RescheduleModal from './RescheduleModal';
import SemesterPath from './SemesterPath';
import TaskList from './TaskList';
import TodayTodos from './TodayTodos';
import WeekLoad from './WeekLoad';

function greeting(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function describeDay(tasks) {
  const left = tasks.filter((t) => !t.completed);
  if (tasks.length === 0) return 'Nothing is planned for today. Enjoy the breather.';
  if (left.length === 0) return `Everything for today is done. That's ${pluralize(tasks.length, 'topic')}.`;
  const minutes = left.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
  const time = minutes > 0 ? `, about ${formatMinutes(minutes)}` : '';
  return `${pluralize(left.length, 'topic')} left today${time}.`;
}

// "Next up is Linked lists on Mon, Dec 28, with 2 more topics."
function describeNext(next) {
  if (!next) return null;
  const [first, ...others] = next.tasks;
  const more = others.length > 0 ? `, with ${pluralize(others.length, 'more topic')}` : '';
  return `Next up is ${first.conceptName} on ${weekdayShort(next.date)}, ${shortDate(next.date)}${more}.`;
}

// Work left on days that have passed.
function Overdue({ count, onReplanned }) {
  if (count === 0) return null;
  return (
    <div className="notice">
      <Icon name="tune" />
      <div className="notice__text">
        <p className="notice__title">{pluralize(count, 'topic')} left from earlier days</p>
        <p>Replanning spreads all unfinished work over the days ahead.</p>
      </div>
      <ReplanButton onReplanned={onReplanned} />
    </div>
  );
}

function CourseProgress({ courses }) {
  const courseStyle = useCourseStyle();
  if (courses.length === 0) return null;
  return (
    <section className="dash-section" aria-labelledby="progress-title">
      <h2 id="progress-title">Course progress</h2>
      <div className="course-progress">
        {courses.map((c) => (
          <div className="course-progress__card" key={c.id} style={courseStyle(c.id)}>
            <span className="course-progress__name">{c.name}</span>
            <span className="course-progress__percent">{c.pct}%</span>
            <ProgressBar value={c.pct} label={`${c.name} progress`} />
            <span className="course-progress__meta">{c.done} / {c.total} topics</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// The Today home. needsSetup: no study days and hours are saved.
export default function Dashboard({ onAddCourse, needsSetup = false, onSetup, onOpenTopic, onOpenRecall }) {
  const now = new Date();
  const todayStr = useToday();
  const { schedule, error, taskError, busyId, reload, setCompleted, move } = useSchedule();
  const { start: startFocus } = useFocus();
  const [courses, setCourses] = useState([]);
  const [warnings, setWarnings] = useState(null);
  const warningsRequest = useRef(null);
  const [streak, setStreak] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);

  // Only the latest warnings request may update the banner: starting one aborts
  // the previous. A failure is silent and keeps whatever the banner showed.
  function fetchWarnings() {
    warningsRequest.current?.abort();
    const controller = new AbortController();
    warningsRequest.current = controller;
    fetch(`${API_BASE}/schedule/warnings?today=${localToday()}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load warnings.');
        return r.json();
      })
      .then((data) => {
        if (!controller.signal.aborted) setWarnings(data);
      })
      .catch(() => {});
  }

  useEffect(() => {
    fetchWarnings();
    window.addEventListener(PLAN_CHANGED, fetchWarnings);
    return () => {
      window.removeEventListener(PLAN_CHANGED, fetchWarnings);
      warningsRequest.current?.abort();
    };
  }, [todayStr]);

  // Fetched apart from the plan, so a slow or failed request never blocks it.
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/courses?today=${todayStr}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setCourses(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, [todayStr]);

  // The same streak as in Progress. Loaded again when the plan changes, and left out if it fails.
  useEffect(() => {
    if (schedule === null) return undefined;
    const controller = new AbortController();
    const load = () => requestJSON(`/insights?today=${localToday()}`, { signal: controller.signal }, 'Failed to load your streak.')
      .then((data) => setStreak(data.streak?.current ?? 0))
      .catch(() => {});
    load();
    window.addEventListener(SESSION_SAVED, load);
    return () => {
      controller.abort();
      window.removeEventListener(SESSION_SAVED, load);
    };
  }, [schedule, todayStr]);

  async function handleToggle(taskId, completed) {
    if (await setCompleted(todayStr, taskId, completed)) fetchWarnings();
  }

  async function handlePostpone(taskId) {
    if (await move(taskId, shiftDate(localToday(), 1))) fetchWarnings();
  }

  function handleRescheduled() {
    reload();
    fetchWarnings();
  }

  const plan = schedule ?? {};
  const tasks = plan[todayStr] ?? [];
  const done = tasks.filter((t) => t.completed).length;
  const allDone = tasks.length > 0 && done === tasks.length;
  const hasPlan = Object.keys(plan).length > 0;
  const assessments = upcomingAssessments(courses, todayStr);
  const span = hasPlan ? semesterSpan(plan, courses, todayStr) : null;

  // Not twice: the warning has the same button when planning again solves it.
  const offerReplan = !needsSetup && warnings?.fix?.action !== 'reschedule';

  const setupPrompt = needsSetup && courses.length > 0 && (
    <div className="notice notice--accent">
      <Icon name="tune" />
      <div className="notice__text">
        <p className="notice__title">Finish setting up</p>
        <p>Choose your study days and hours so StudyOS can plan your courses.</p>
      </div>
      <button className="btn-primary" onClick={onSetup}>Finish setup</button>
    </div>
  );

  return (
    <div className="dashboard">
      <header className={`hero${allDone ? ' hero--done' : ''}`}>
        <div className="hero__top">
          <div className="hero__text">
            <p className="hero__date">
              {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
            <h1>{greeting(now.getHours())}</h1>
            {hasPlan && <p className="hero__summary">{describeDay(tasks)}</p>}
            {hasPlan && (
              <ul className="hero__facts">
                {streak > 0 && <li><Icon name="flame" />{streak}-day streak</li>}
                {assessments.length > 0 && (
                  <li>
                    <Icon name="flag" />
                    {assessments[0].description || assessments[0].type || 'Assessment'}{' '}
                    {dayLabel(assessments[0].days, { capitalize: false })}
                  </li>
                )}
              </ul>
            )}
          </div>
          {tasks.length > 0 && (
            <ProgressRing value={(done / tasks.length) * 100} size={112} stroke={11}>
              {allDone ? <Icon name="check" /> : <span><b>{done}</b>/{tasks.length}</span>}
            </ProgressRing>
          )}
        </div>
        {span && <SemesterPath span={span} todayStr={todayStr} />}
        {allDone && <div className="confetti" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} />)}</div>}
      </header>

      <PlanWarning
        warnings={warnings}
        onReschedule={() => setModalOpen(true)}
        onReplanned={handleRescheduled}
      />

      {error && <p className="error" role="alert">{error}</p>}
      {!error && schedule === null && (
        <div className="skeleton-stack" aria-hidden="true">
          <div className="skeleton" style={{ height: '4rem' }} />
          <div className="skeleton" style={{ height: '4rem' }} />
          <div className="skeleton" style={{ height: '4rem' }} />
        </div>
      )}
      {schedule !== null && !hasPlan && (
        setupPrompt || (
          <EmptyState
            icon="courses"
            title="No study plan yet"
            body="Add a course and generate a schedule to see your daily plan here."
          >
            <button className="btn-primary" onClick={onAddCourse}>Add a course</button>
          </EmptyState>
        )
      )}
      {schedule !== null && !hasPlan && <TodayTodos />}
      {hasPlan && (
        <>
          {setupPrompt}
          {offerReplan && <Overdue count={countOverdue(plan, todayStr)} onReplanned={handleRescheduled} />}
          <div className="dash-columns">
            <section className="dash-section" aria-labelledby="today-title">
              <div className="section-header">
                <h2 id="today-title">Today&rsquo;s plan</h2>
                <button type="button" className="btn-secondary btn-secondary--small" onClick={() => setModalOpen(true)}>
                  Reschedule
                </button>
              </div>
              {taskError && <p className="error" role="alert">{taskError}</p>}
              {tasks.length > 0 ? (
                <TaskList
                  tasks={tasks}
                  busyId={busyId}
                  onToggle={handleToggle}
                  onOpen={onOpenTopic}
                  onFocus={startFocus}
                  onPostpone={handlePostpone}
                />
              ) : (
                <EmptyState
                  inline
                  icon="sun"
                  title="Nothing scheduled today"
                  body={describeNext(nextStudyDay(plan, todayStr))}
                />
              )}
              <TodayTodos />
            </section>
            <div className="dash-side">
              <RecallPrompt onOpen={onOpenRecall} />
              <ComingUp assessments={assessments} />
              <WeekLoad days={dailyLoad(plan, todayStr)} />
            </div>
          </div>
          <CourseProgress courses={perCourseProgress(plan, courses)} />
        </>
      )}

      <RescheduleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onRescheduled={handleRescheduled}
      />
    </div>
  );
}
