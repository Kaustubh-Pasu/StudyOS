import TodoItem from './TodoItem';

export default function TodoList({ todos, today, courses, busyId, onToggle, onSave, onRemove }) {
  if (todos.length === 0) return null;
  return (
    <ul className="todo-list">
      {todos.map((todo) => (
        <TodoItem
          key={todo.id}
          todo={todo}
          today={today}
          courses={courses}
          busy={busyId === todo.id}
          onToggle={onToggle}
          onSave={onSave}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}
