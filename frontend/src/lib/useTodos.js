import { sendJSON } from './api';
import { localToday } from './today';

const TODOS_CHANGED = 'studyos:todos-changed';

// Tells every open list of to-dos to load again.
export const announceTodosChange = () => window.dispatchEvent(new Event(TODOS_CHANGED));

export async function addTodo(todo) {
  const saved = await sendJSON('/todos', 'POST', { ...todo, today: localToday() }, 'Failed to add this. Try again.');
  announceTodosChange();
  return saved;
}
