const { getDb, transaction } = require('./index');

const SELECT = `
  SELECT todos.id AS id, todos.title AS title, todos.due_on AS dueOn, todos.due_time AS dueTime,
         todos.course_id AS courseId, courses.name AS courseName, todos.done_on AS doneOn,
         todos.created_at AS createdAt
  FROM todos
  LEFT JOIN courses ON courses.id = todos.course_id
`;

// Open to-dos, and those finished in the last seven days including today.
// Days come first, undated last; then the time of day, untimed last; then age.
function listTodos(today, doneFrom) {
  return getDb()
    .prepare(
      `${SELECT}
       WHERE todos.done_on IS NULL OR (todos.done_on >= ? AND todos.done_on <= ?)
       ORDER BY todos.due_on IS NULL, todos.due_on,
                todos.due_time IS NULL, todos.due_time,
                todos.created_at, todos.id`
    )
    .all(doneFrom, today)
    .map((row) => ({ ...row }));
}

function getTodo(id) {
  const row = getDb().prepare(`${SELECT} WHERE todos.id = ?`).get(id);
  return row ? { ...row } : null;
}

function insertTodo({ id, title, dueOn, dueTime, courseId, createdAt }) {
  getDb()
    .prepare(
      `INSERT INTO todos (id, course_id, title, due_on, due_time, done_on, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`
    )
    .run(id, courseId, title, dueOn, dueTime, createdAt);
  return getTodo(id);
}

// Puts a deleted to-do back with the same id. A retry finds the row already there.
function restoreTodo({ id, title, dueOn, dueTime, courseId, doneOn, createdAt }) {
  return transaction(() => {
    const existing = getTodo(id);
    if (existing) return existing;
    getDb()
      .prepare(
        `INSERT INTO todos (id, course_id, title, due_on, due_time, done_on, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, courseId, title, dueOn, dueTime, doneOn, createdAt);
    return getTodo(id);
  });
}

function updateTodo(id, { title, dueOn, dueTime, courseId, doneOn }) {
  getDb()
    .prepare(
      `UPDATE todos SET title = ?, due_on = ?, due_time = ?, course_id = ?, done_on = ?
       WHERE id = ?`
    )
    .run(title, dueOn, dueTime, courseId, doneOn, id);
  return getTodo(id);
}

function deleteTodo(id) {
  return getDb().prepare('DELETE FROM todos WHERE id = ?').run(id).changes > 0;
}

module.exports = { listTodos, getTodo, insertTodo, restoreTodo, updateTodo, deleteTodo };
