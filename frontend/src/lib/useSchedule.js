import { useEffect, useRef, useState } from 'react';
import { requestJSON, sendJSON } from './api';
import { localToday } from './today';

const NOTHING_PLANNED = 404;
export const PLAN_CHANGED = 'studyos:plan-changed';

// Tells every open screen to load the plan again, after something else changed it.
export const announcePlanChange = () => window.dispatchEvent(new Event(PLAN_CHANGED));

// Loads the plan, and marks tasks finished or not. `schedule` is null until the first load,
// and {} when nothing is planned. A later load keeps the old plan on screen meanwhile.
export function useSchedule() {
  const [schedule, setSchedule] = useState(null);
  const [error, setError] = useState(null); // the plan couldn't be loaded
  const [taskError, setTaskError] = useState(null); // a task couldn't be changed
  const [busyId, setBusyId] = useState(null); // the task being changed
  const request = useRef(null);

  async function load() {
    request.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    setError(null);
    try {
      const data = await requestJSON('/schedule', { signal }, 'Failed to load schedule.').catch((err) => {
        if (err.status === NOTHING_PLANNED) return {};
        throw err;
      });
      if (!signal.aborted) setSchedule(data);
    } catch (err) {
      if (!signal.aborted) setError(err.message);
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  useEffect(() => {
    load();
    window.addEventListener(PLAN_CHANGED, load);
    return () => {
      window.removeEventListener(PLAN_CHANGED, load);
      request.current?.abort();
    };
  }, []);

  // `date` is the day the task is shown on. Resolves to whether it worked.
  async function setCompleted(date, taskId, completed) {
    setBusyId(taskId);
    setTaskError(null);
    try {
      const body = { date, taskId, today: localToday() };
      if (!completed) body.completed = false;
      await sendJSON('/schedule/complete', 'PATCH', body, 'Failed to save this. Try again.');
      setSchedule((plan) => ({
        ...plan,
        [date]: (plan[date] ?? []).map((task) => (task.id === taskId ? { ...task, completed } : task)),
      }));
      if (request.current) load(); // what it is about to bring may be from before this change
      return true;
    } catch (err) {
      setTaskError(err.message);
      return false;
    } finally {
      setBusyId(null);
    }
  }

  // Resolves to whether it worked.
  async function move(taskId, date) {
    setBusyId(taskId);
    setTaskError(null);
    try {
      const body = { taskId, date, today: localToday() };
      await sendJSON('/schedule/move', 'PATCH', body, 'Failed to move this. Try again.');
      await load();
      return true;
    } catch (err) {
      setTaskError(err.message);
      return false;
    } finally {
      setBusyId(null);
    }
  }

  return { schedule, error, taskError, busyId, reload: load, setCompleted, move };
}
