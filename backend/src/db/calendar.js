const { getDb } = require('./index');

// Reads all scheduled and finished plan entries in day order for the calendar feed.
function getPlanEntries() {
  return getDb()
    .prepare(
      `SELECT entries.planned_on AS date, entries.completed AS completed,
              concepts.id AS conceptId, concepts.name AS conceptName,
              concepts.difficulty AS difficulty,
              courses.id AS courseId, courses.name AS courseName
       FROM (
         SELECT concept_id, planned_on, position, 0 AS completed FROM plan
         UNION ALL
         SELECT concept_id, planned_on, position, 1 AS completed FROM completions
       ) AS entries
       JOIN concepts ON concepts.id = entries.concept_id
       JOIN modules ON modules.id = concepts.module_id
       JOIN courses ON courses.id = modules.course_id
       ORDER BY entries.planned_on, entries.position, concepts.id`
    )
    .all()
    .map((row) => ({ ...row, completed: row.completed === 1 }));
}

// Reads all course assessments with their module and course names so multi-module
// assessments can be grouped cleanly in pure logic.
function getAssessmentRows() {
  return getDb()
    .prepare(
      `SELECT courses.id AS courseId, courses.name AS courseName,
              modules.id AS moduleId, modules.name AS moduleName,
              assessments.type AS type, assessments.date AS date,
              assessments.description AS description
       FROM assessments
       JOIN modules ON modules.id = assessments.module_id
       JOIN courses ON courses.id = modules.course_id
       ORDER BY courses.id, modules.position, assessments.position`
    )
    .all()
    .map((row) => ({ ...row }));
}

// Reads open to-dos that have a due date; undated or finished to-dos do not appear
// on an external calendar.
function getOpenDatedTodos() {
  return getDb()
    .prepare(
      `SELECT todos.id AS id, todos.title AS title, todos.due_on AS dueOn,
              todos.due_time AS dueTime, courses.name AS courseName
       FROM todos
       LEFT JOIN courses ON courses.id = todos.course_id
       WHERE todos.done_on IS NULL AND todos.due_on IS NOT NULL
       ORDER BY todos.due_on,
                CASE WHEN todos.due_time IS NULL THEN 1 ELSE 0 END,
                todos.due_time, todos.created_at, todos.id`
    )
    .all()
    .map((row) => ({ ...row }));
}

module.exports = { getPlanEntries, getAssessmentRows, getOpenDatedTodos };
