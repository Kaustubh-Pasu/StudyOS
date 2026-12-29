import { useEffect, useState } from 'react';
import { API_BASE } from '../lib/api';
import { assessmentsByDate, todosByDate } from '../lib/calendar';
import { shiftDate, weekdayShort } from '../lib/dashboard';
import { useFocus } from '../lib/focusTimer';
import { formatMinutes, pluralize } from '../lib/format';
import { useToday } from '../lib/today';
import { useCourseStyle } from '../lib/courseColor';
import { useSchedule } from '../lib/useSchedule';
import { useTodos } from '../lib/useTodos';
import CalendarView from './CalendarView';
import EmptyState from './EmptyState';
import Icon from './Icon';
import ProgressBar from './ProgressBar';
import RescheduleModal from './RescheduleModal';
import TaskList from './TaskList';
import TodoList from './TodoList';

function formatDate(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

// The seven days, Sunday first, around the one that is shown.
function weekOf(dateStr) {
  const sunday = shiftDate(dateStr, -new Date(`${dateStr}T12:00:00`).getDay());
  return Array.from({ length: 7 }, (_, i) => shiftDate(sunday, i));
}

const examName = ({ description, type }) => description || type || 'Assessment';

function WeekStrip({ viewDate, todayStr, schedule, exams, todos, onSelect }) {
  const courseStyle = useCourseStyle();
  return (
    <div className="week-strip">
      <button type="button" className="icon-button" aria-label="Previous week" onClick={() => onSelect(shiftDate(viewDate, -7))}>
        <Icon name="left" />
      </button>
      <div className="week-strip__days">
        {weekOf(viewDate).map((date) => {
          const tasks = schedule[date] ?? [];
          const dayTodos = (todos.get(date) ?? []).filter((todo) => !todo.doneOn);
          const courseIds = [...new Set(tasks.map((t) => t.courseId))];
          const name = [
            formatDate(date),
            date === todayStr && 'today',
            tasks.length > 0 ? `${tasks.length} planned` : 'nothing planned',
            dayTodos.length > 0 && pluralize(dayTodos.length, 'to-do'),
            ...(exams.get(date) ?? []).map(examName),
          ].filter(Boolean).join(', ');
          return (
            <button
              key={date}
              type="button"
              className={`day-pill${date === todayStr ? ' day-pill--today' : ''}`}
              aria-pressed={date === viewDate}
              aria-label={name}
              onClick={() => onSelect(date)}
            >
              {exams.has(date) && (
                <span className="day-pill__exam" style={courseStyle(exams.get(date)[0].courseId)}><Icon name="flag" /></span>
              )}
              <span>{weekdayShort(date)}</span>
              <b>{Number(date.slice(8))}</b>
              <span className="day-pill__dots">
                {courseIds.slice(0, 4).map((id) => <i key={id} style={courseStyle(id)} />)}
                {dayTodos.length > 0 && <i className="day-pill__todo" />}
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className="icon-button" aria-label="Next week" onClick={() => onSelect(shiftDate(viewDate, 7))}>
        <Icon name="right" />
      </button>
    </div>
  );
}

function DayView({
  viewDate, todayStr, tasks, exams, dayTodos, courses, busyId, todoBusyId,
  onToggle, onOpen, onFocus, onPostpone, onTodoToggle, onTodoSave, onTodoRemove,
}) {
  const courseStyle = useCourseStyle();
  const done = tasks.filter((t) => t.completed).length;
  const minutes = tasks.reduce((sum, t) => sum + (t.minutes ?? 0), 0);
  return (
    <section aria-labelledby="day-title">
      <div className="day-head">
        <h2 id="day-title">
          {viewDate === todayStr && <span className="today-badge">Today</span>}
          {formatDate(viewDate)}
        </h2>
        {tasks.length > 0 && (
          <p>
            {done} / {tasks.length} complete{minutes > 0 && ` · ${formatMinutes(minutes)}`}
          </p>
        )}
      </div>
      {exams.length > 0 && (
        <ul className="day-exams">
          {exams.map((exam, i) => (
            <li key={i} style={courseStyle(exam.courseId)}>
              <Icon name="flag" /><b>{examName(exam)}</b> {exam.course}
            </li>
          ))}
        </ul>
      )}
      {tasks.length === 0 ? (
        <EmptyState inline icon="sun" title="Nothing scheduled" body="No study tasks for this day." />
      ) : (
        <>
          <ProgressBar value={Math.round((done / tasks.length) * 100)} label="Day's progress" />
          <TaskList
            tasks={tasks}
            busyId={busyId}
            onToggle={onToggle}
            onOpen={onOpen}
            onFocus={onFocus}
            onPostpone={onPostpone}
          />
        </>
      )}
      {dayTodos.length > 0 && (
        <div className="day-todos">
          <h3>To-dos</h3>
          <TodoList
            todos={dayTodos}
            today={todayStr}
            courses={courses}
            busyId={todoBusyId}
            onToggle={onTodoToggle}
            onSave={onTodoSave}
            onRemove={onTodoRemove}
          />
        </div>
      )}
    </section>
  );
}

export default function ScheduleView({ onAddCourse, onOpenTopic }) {
  const todayStr = useToday();
  const { schedule, error, taskError, busyId, reload, setCompleted, move } = useSchedule();
  const { todos, error: todoError, reload: reloadTodos, update, toggle, remove } = useTodos();
  const { start: startFocus } = useFocus();
  const [courses, setCourses] = useState([]); // for their exams
  const [viewDate, setViewDate] = useState(todayStr);
  const [shownToday, setShownToday] = useState(todayStr);
  const [modalOpen, setModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState('day'); // 'day' | 'calendar'
  const [todoBusyId, setTodoBusyId] = useState(null);
  const [todoActionError, setTodoActionError] = useState(null);

  // At midnight today's page moves to the new day. Any other day that is open stays.
  if (shownToday !== todayStr) {
    setShownToday(todayStr);
    if (viewDate === shownToday) setViewDate(todayStr);
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/courses?today=${todayStr}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setCourses(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, [todayStr]);

  const exams = assessmentsByDate(courses);
  const datedTodos = todosByDate(todos);
  const hasTodos = (todos ?? []).some((todo) => todo.dueOn);

  function openDay(date) {
    setViewDate(date);
    setViewMode('day');
  }

  async function runTodo(id, work) {
    setTodoBusyId(id);
    setTodoActionError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setTodoActionError(err.message);
      return false;
    } finally {
      setTodoBusyId(null);
    }
  }

  function content() {
    if (error) return <p className="error" role="alert">{error}</p>;
    if (schedule === null) {
      return (
        <div className="skeleton-stack" aria-hidden="true">
          <div className="skeleton" style={{ height: '5rem' }} />
          <div className="skeleton" style={{ height: '4rem' }} />
          <div className="skeleton" style={{ height: '4rem' }} />
        </div>
      );
    }
    if (Object.keys(schedule).length === 0 && !hasTodos) {
      return (
        <EmptyState
          icon="calendar"
          title="No study plan yet"
          body="Add a course and generate a schedule to see your daily plan here."
        >
          <button className="btn-primary" onClick={onAddCourse}>Add a course</button>
        </EmptyState>
      );
    }
    if (viewMode === 'calendar') {
      return (
        <CalendarView
          schedule={schedule}
          exams={exams}
          todos={datedTodos}
          onSelectDate={openDay}
          today={todayStr}
        />
      );
    }
    return (
      <>
        <WeekStrip
          viewDate={viewDate}
          todayStr={todayStr}
          schedule={schedule}
          exams={exams}
          todos={datedTodos}
          onSelect={setViewDate}
        />
        {taskError && <p className="error" role="alert">{taskError}</p>}
        {todoActionError && <p className="error" role="alert">{todoActionError}</p>}
        <DayView
          viewDate={viewDate}
          todayStr={todayStr}
          tasks={schedule[viewDate] ?? []}
          exams={exams.get(viewDate) ?? []}
          dayTodos={datedTodos.get(viewDate) ?? []}
          courses={courses}
          busyId={busyId}
          todoBusyId={todoBusyId}
          onToggle={(id, completed) => setCompleted(viewDate, id, completed)}
          onOpen={onOpenTopic}
          onFocus={startFocus}
          onPostpone={(id) => move(id, shiftDate(viewDate < todayStr ? todayStr : viewDate, 1))}
          onTodoToggle={(id, done) => runTodo(id, () => toggle(id, done))}
          onTodoSave={(id, fields) => runTodo(id, () => update(id, fields))}
          onTodoRemove={(id) => runTodo(id, () => remove(id))}
        />
      </>
    );
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>My Schedule</h1>
        <div className="screen-head__actions">
          <div className="toggle" role="group" aria-label="Schedule view">
            {['day', 'calendar'].map((mode) => (
              <button
                key={mode}
                type="button"
                className={viewMode === mode ? 'active' : ''}
                aria-pressed={viewMode === mode}
                onClick={() => setViewMode(mode)}
              >
                {mode === 'day' ? 'Day' : 'Calendar'}
              </button>
            ))}
          </div>
          {viewDate !== todayStr && viewMode === 'day' && (
            <button type="button" className="btn-secondary" onClick={() => setViewDate(todayStr)}>
              Back to today
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setModalOpen(true)}
            aria-label="Open reschedule assistant"
          >
            Reschedule
          </button>
        </div>
      </div>
      {todoError && (
        <div className="notice">
          <p className="notice__text error" role="alert">{todoError}</p>
          <button type="button" className="btn-secondary" onClick={reloadTodos}>Try again</button>
        </div>
      )}
      {content()}
      <RescheduleModal open={modalOpen} onClose={() => setModalOpen(false)} onRescheduled={reload} />
    </div>
  );
}
