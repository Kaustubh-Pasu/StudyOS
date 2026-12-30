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
// `onToggle(id, completed)`; `busyId` is the topic being saved.
export default function TaskList({ tasks, busyId, onToggle }) {
  const courseStyle = useCourseStyle();
  return (
    <ul className="task-list">
      {tasks.map(({ id, conceptName, courseId, courseName, difficulty, minutes, completed }) => (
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
            <span className="task__name">{conceptName}</span>
            <span className="task__course">{courseName}</span>
            {completed && <span className="sr-only">Completed</span>}
          </span>
          <span className="task__facts">
            {minutes > 0 && <span>{formatMinutes(minutes)}</span>}
            <Difficulty value={difficulty} />
          </span>
        </li>
      ))}
    </ul>
  );
}
