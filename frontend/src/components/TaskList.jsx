import { formatMinutes } from '../lib/format';
import { useCourseStyle } from '../lib/courseColor';
import Icon from './Icon';

const LEVELS = [1, 2, 3, 4, 5];

function Difficulty({ value }) {
  return (
    <span className="difficulty" role="img" title={`Difficulty ${value}/5`} aria-label={`Difficulty ${value} out of 5`}>
      {LEVELS.map((level) => <i key={level} className={level <= value ? 'on' : ''} />)}
    </span>
  );
}

// The topics of one day, each with a button to finish it or take that back.
// `onToggle(id, completed)`; `busyId` is the topic being saved. The rest is optional:
// `onOpen(id)` opens the topic, `onFocus(task)` starts a timer for it and `onPostpone(id)`
// moves it to the next day.
export default function TaskList({ tasks, busyId, onToggle, onOpen, onFocus, onPostpone }) {
  const courseStyle = useCourseStyle();
  return (
    <ul className="task-list">
      {tasks.map((task) => {
        const { id, conceptName, courseId, courseName, difficulty, minutes, completed } = task;
        return (
          <li key={id} className={`task${completed ? ' task--done' : ''}`} style={courseStyle(courseId)}>
            <button
              type="button"
              className="task__check"
              aria-label={`Mark "${conceptName}" ${completed ? 'not done' : 'complete'}`}
              title={completed ? 'Mark as not done' : 'Mark as done'}
              disabled={busyId === id}
              onClick={() => onToggle(id, !completed)}
            >
              <Icon name="check" />
            </button>
            <span className="task__text">
              {onOpen ? (
                <button type="button" className="task__name task__open" onClick={() => onOpen(id)}>{conceptName}</button>
              ) : (
                <span className="task__name">{conceptName}</span>
              )}
              <span className="task__course">{courseName}</span>
              {completed && <span className="sr-only">Completed</span>}
            </span>
            <span className="task__facts">
              {minutes > 0 && <span>{formatMinutes(minutes)}</span>}
              <Difficulty value={difficulty} />
            </span>
            {!completed && (onFocus || onPostpone) && (
              <span className="task__actions">
                {onPostpone && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Move "${conceptName}" to the next day`}
                    title="Move to the next day"
                    disabled={busyId === id}
                    onClick={() => onPostpone(id)}
                  >
                    <Icon name="later" />
                  </button>
                )}
                {onFocus && (
                  <button
                    type="button"
                    className="icon-button task__focus"
                    aria-label={`Start studying "${conceptName}"`}
                    title="Start a focus timer"
                    onClick={() => onFocus(task)}
                  >
                    <Icon name="play" />
                  </button>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
