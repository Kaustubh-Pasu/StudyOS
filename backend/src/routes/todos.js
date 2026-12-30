const crypto = require('crypto');
const express = require('express');
const { getCourse } = require('../db/courses');
const { listTodos, getTodo, insertTodo, restoreTodo, updateTodo, deleteTodo } = require('../db/todos');
const { addDays, isValidDate } = require('../lib/dates');
const { RequestError, sendError } = require('../lib/errors');
const { isValidCourseId } = require('../lib/paths');
const { resolveToday } = require('../lib/today');

const router = express.Router();

const TITLE_MAX = 300;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DONE_WINDOW_DAYS = 7; // done today or in the seven days before it

function readTitle(value) {
  if (typeof value !== 'string') {
    throw new RequestError('Give this to-do a title.');
  }
  const title = value.trim();
  if (title.length < 1 || title.length > TITLE_MAX) {
    throw new RequestError('A title is 1 to 300 characters.');
  }
  return title;
}

function readDueOn(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!isValidDate(value)) {
    throw new RequestError('The day must be a real date written as YYYY-MM-DD.');
  }
  return value;
}

function readDueTime(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !TIME_PATTERN.test(value)) {
    throw new RequestError('The time must be written as HH:MM.');
  }
  return value;
}

function readCourseId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!isValidCourseId(value) || !getCourse(value)) {
    throw new RequestError('Course not found.', 404);
  }
  return value;
}

function requireDayForTime(dueOn, dueTime) {
  if (dueTime && !dueOn) {
    throw new RequestError('A time needs a day.');
  }
}

function requireTodo(id) {
  const todo = getTodo(id);
  if (!todo) throw new RequestError('To-do not found.', 404);
  return todo;
}

function readDoneOn(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!isValidDate(value)) {
    throw new RequestError('The completion day must be a real date written as YYYY-MM-DD.');
  }
  return value;
}

// Ids and times follow the rules of an import, so whatever is restored can be exported again.
function readTodoId(value) {
  if (!isValidCourseId(value)) throw new RequestError('This to-do id is not valid.');
  return value;
}

function readCreatedAt(value) {
  if (typeof value !== 'string') {
    throw new RequestError('createdAt is missing.');
  }
  return value;
}

// GET /todos?today= — open to-dos, and those done in the last 7 days
router.get('/', (req, res) => {
  try {
    const today = resolveToday(req.query.today);
    res.json(listTodos(today, addDays(today, -DONE_WINDOW_DAYS)));
  } catch (err) {
    sendError(res, err, 'GET /todos error', 'Failed to read to-dos.');
  }
});

// POST /todos — { title, dueOn, dueTime, courseId, today }
router.post('/', (req, res) => {
  try {
    resolveToday(req.body?.today);
    const title = readTitle(req.body?.title);
    const dueOn = readDueOn(req.body?.dueOn);
    const dueTime = readDueTime(req.body?.dueTime);
    const courseId = readCourseId(req.body?.courseId);
    requireDayForTime(dueOn, dueTime);
    const todo = insertTodo({
      id: crypto.randomUUID(),
      title,
      dueOn,
      dueTime,
      courseId,
      createdAt: new Date().toISOString(),
    });
    res.status(201).json(todo);
  } catch (err) {
    sendError(res, err, 'POST /todos error', 'Failed to add this to-do.');
  }
});

// PUT /todos/:id — restore a deleted to-do with its original id and completion date
router.put('/:id', (req, res) => {
  try {
    resolveToday(req.body?.today);
    const title = readTitle(req.body?.title);
    const dueOn = readDueOn(req.body?.dueOn);
    const dueTime = readDueTime(req.body?.dueTime);
    const courseId = readCourseId(req.body?.courseId);
    requireDayForTime(dueOn, dueTime);
    const todo = restoreTodo({
      id: readTodoId(req.params.id),
      title,
      dueOn,
      dueTime,
      courseId,
      doneOn: readDoneOn(req.body?.doneOn),
      createdAt: readCreatedAt(req.body?.createdAt),
    });
    res.json(todo);
  } catch (err) {
    sendError(res, err, 'PUT /todos/:id error', 'Failed to restore this to-do.');
  }
});

// PATCH /todos/:id — any of title, dueOn, dueTime, courseId, or { done, today }
router.patch('/:id', (req, res) => {
  try {
    const today = resolveToday(req.body?.today);
    const current = requireTodo(req.params.id);
    const body = req.body ?? {};

    const title = body.title !== undefined ? readTitle(body.title) : current.title;
    let dueOn = body.dueOn !== undefined ? readDueOn(body.dueOn) : current.dueOn;
    let dueTime = body.dueTime !== undefined ? readDueTime(body.dueTime) : current.dueTime;
    const courseId = body.courseId !== undefined ? readCourseId(body.courseId) : current.courseId;

    // Clearing the day also clears a time that would otherwise have nowhere to sit.
    if (body.dueOn !== undefined && dueOn === null && body.dueTime === undefined) {
      dueTime = null;
    }
    requireDayForTime(dueOn, dueTime);

    let doneOn = current.doneOn;
    if (body.done !== undefined) {
      if (typeof body.done !== 'boolean') {
        throw new RequestError('done must be true or false.');
      }
      doneOn = body.done ? today : null;
    }

    res.json(updateTodo(current.id, { title, dueOn, dueTime, courseId, doneOn }));
  } catch (err) {
    sendError(res, err, 'PATCH /todos/:id error', 'Failed to update this to-do.');
  }
});

// DELETE /todos/:id
router.delete('/:id', (req, res) => {
  try {
    if (!deleteTodo(req.params.id)) {
      throw new RequestError('To-do not found.', 404);
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /todos/:id error', 'Failed to delete this to-do.');
  }
});

module.exports = router;
