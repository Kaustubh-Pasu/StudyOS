import { useEffect, useRef, useState } from 'react';
import { requestJSON, sendJSON } from '../lib/api';
import { useCourseStyle } from '../lib/courseColor';
import { SESSION_SAVED, useFocus } from '../lib/focusTimer';
import { localToday } from '../lib/today';
import { describeStatus, describeStudyTime, useAiReady, useNotes } from '../lib/topic';
import { PLAN_CHANGED, announcePlanChange } from '../lib/useSchedule';
import EmptyState from './EmptyState';
import Icon from './Icon';
import ProgressBar from './ProgressBar';
import TopicCards from './TopicCards';
import TopicGuide from './TopicGuide';
import TopicNotes from './TopicNotes';

const GONE = 404;

// Loads the topic, and again after the plan changed or study time was saved. The old
// one stays on screen meanwhile, and also when a later load fails.
function useTopic(topicId) {
  const [topic, setTopic] = useState(null);
  const [error, setError] = useState(null);
  const request = useRef(null);

  async function load() {
    request.current?.abort();
    const { signal } = (request.current = new AbortController());
    setError(null);
    try {
      const path = `/topics/${encodeURIComponent(topicId)}`;
      const data = await requestJSON(path, { signal }, 'Failed to load this topic.');
      if (!signal.aborted) setTopic(data);
    } catch (err) {
      if (!signal.aborted) setError(err);
    }
  }

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [topicId]);

  useEffect(() => {
    window.addEventListener(PLAN_CHANGED, load);
    window.addEventListener(SESSION_SAVED, load);
    return () => {
      window.removeEventListener(PLAN_CHANGED, load);
      window.removeEventListener(SESSION_SAVED, load);
    };
  }, [topicId]);

  return { topic, error, reload: load, setTopic };
}

function BackButton({ onBack }) {
  return (
    <button type="button" className="btn-delete topic-page__back" onClick={onBack}>
      <Icon name="left" />
      Back
    </button>
  );
}

function LoadProblem({ error, onRetry }) {
  if (error.status === GONE) {
    return (
      <EmptyState
        icon="courses"
        title="This topic is gone"
        body="It was removed from its course, or the course was deleted."
      />
    );
  }
  return (
    <div className="notice notice--warn">
      <Icon name="alert" />
      <p className="notice__text" role="alert">{error.message}</p>
      <button type="button" className="btn-secondary" onClick={onRetry}>Try again</button>
    </div>
  );
}

function Neighbor({ label, topic, onOpen }) {
  if (!topic) return null;
  return (
    <span className="topic-page__neighbor">
      {label}{' '}
      {onOpen ? (
        <button type="button" onClick={() => onOpen(topic.id)}>{topic.name}</button>
      ) : (
        <b>{topic.name}</b>
      )}
    </span>
  );
}

function TopicActions({ topic, busy, onSetFinished }) {
  const { active, start } = useFocus();
  const { id, name, courseId, courseName, minutes, status } = topic;
  const finished = status === 'finished';
  const timed = active?.task?.id === id;
  return (
    <div className="topic-page__actions">
      <button
        type="button"
        className={finished ? 'btn-secondary' : 'btn-primary'}
        disabled={timed}
        onClick={() => start({ id, conceptName: name, courseId, courseName, minutes })}
      >
        <Icon name="play" />
        {timed ? 'Timer is on' : 'Start focus timer'}
      </button>
      {status !== 'unplanned' && (
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => onSetFinished(!finished)}>
          <Icon name={finished ? 'tune' : 'check'} />
          {finished ? 'Mark as not done' : 'Mark as done'}
        </button>
      )}
    </div>
  );
}

function TopicHead({ topic, onChanged, onOpenTopic }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const { name, difficulty, courseName, moduleName, status, plannedOn, neighbors } = topic;
  const studyTime = describeStudyTime(topic);

  async function setFinished(completed) {
    setBusy(true);
    setError(null);
    const today = localToday();
    try {
      const body = { date: plannedOn, taskId: topic.id, today, completed };
      await sendJSON('/schedule/complete', 'PATCH', body, 'Failed to save this. Try again.');
      onChanged(completed ? { status: 'finished', finishedOn: today } : { status: 'planned', finishedOn: null });
      announcePlanChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <header className="topic-page__head">
      <p className="topic-page__course">
        <span className="course-dot" aria-hidden="true" />
        {courseName} · {moduleName}
      </p>
      <h1>{name}</h1>
      <p className="topic-page__facts">
        <span className={`badge topic-page__status--${status}`}>{describeStatus(topic, localToday())}</span>
        <span>Difficulty {difficulty} of 5</span>
      </p>
      <div className="topic-page__time">
        <ProgressBar value={studyTime.percent} label="Time studied against the plan" />
        <span>{studyTime.text} studied</span>
      </div>
      <TopicActions topic={topic} busy={busy} onSetFinished={setFinished} />
      {error && <p className="error" role="alert">{error}</p>}
      {status === 'unplanned' && (
        <p className="topic-page__hint">
          This topic gets a day when your semester is planned. Set your study hours, or replan if you already have.
        </p>
      )}
      <p className="topic-page__neighbors">
        <Neighbor label="Before this:" topic={neighbors.previous} onOpen={onOpenTopic} />
        <Neighbor label="Next:" topic={neighbors.next} onOpen={onOpenTopic} />
      </p>
    </header>
  );
}

// Mounted once the topic is loaded, because the notes start from what is stored.
function TopicBody({ topic, setTopic, onOpenTopic }) {
  const aiReady = useAiReady();
  const notes = useNotes(topic.id, topic.notes, topic.notesRevision);
  // AI must not be sent notes the student has just changed or removed.
  async function saveNotes() {
    if (!(await notes.save())) throw new Error('Your latest notes could not be saved, so nothing was sent. Try again.');
  }
  const change = (fields) => setTopic((current) => ({ ...current, ...fields }));
  return (
    <>
      <TopicHead topic={topic} onChanged={change} onOpenTopic={onOpenTopic} />
      <div className="topic-page__grid">
        <TopicNotes notes={notes} />
        <TopicGuide topic={topic} aiReady={aiReady} saveNotes={saveNotes} onWritten={(guide) => change({ guide })} />
        <TopicCards topicId={topic.id} aiReady={aiReady} saveNotes={saveNotes} />
      </div>
    </>
  );
}

function TopicSkeleton() {
  return (
    <div className="skeleton-stack" role="status" aria-label="Loading this topic">
      <div className="skeleton topic-page__block" />
      <div className="skeleton topic-page__block" />
    </div>
  );
}

// One topic: where it is in the plan, and everything to study it with. `onOpenTopic(id)` is
// optional and turns the topics before and after it into links.
export default function TopicView({ topicId, onBack, onOpenTopic }) {
  const { topic, error, reload, setTopic } = useTopic(topicId);
  const courseStyle = useCourseStyle();
  return (
    <div className="screen topic-page" style={topic ? courseStyle(topic.courseId) : undefined}>
      <BackButton onBack={onBack} />
      {topic && <TopicBody key={topic.id} topic={topic} setTopic={setTopic} onOpenTopic={onOpenTopic} />}
      {!topic && error && <LoadProblem error={error} onRetry={reload} />}
      {!topic && !error && <TopicSkeleton />}
    </div>
  );
}
