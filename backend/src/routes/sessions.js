const express = require('express');
const { courseIdOfConcept, saveSession, listSessions, deleteSession } = require('../db/sessions');
const { getCourse } = require('../db/courses');
const { isValidDate } = require('../lib/dates');
const { RequestError, sendError } = require('../lib/errors');
const { resolveToday } = require('../lib/today');

const router = express.Router();

const MAX_SECONDS = 12 * 60 * 60;
// What Date.toISOString() writes, or the same with an offset instead of the Z.
const TIMESTAMP = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function readStart(value) {
  const day = typeof value === 'string' && TIMESTAMP.exec(value)?.[1];
  const start = new Date(day && isValidDate(day) ? value : NaN);
  if (Number.isNaN(start.getTime())) {
    throw new RequestError('startedAt must be a time such as 2026-07-06T15:30:00.000Z.');
  }
  return start.toISOString();
}

function readSeconds(value) {
  if (!Number.isInteger(value) || value < 1 || value > MAX_SECONDS) {
    throw new RequestError(`seconds must be a whole number from 1 to ${MAX_SECONDS} (12 hours).`);
  }
  return value;
}

function readId(value, name) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new RequestError(`${name} must be text, or null.`);
  return value;
}

// What was studied. A topic decides the course, whatever course was sent with it.
function readSubject(body) {
  const conceptId = readId(body.conceptId, 'conceptId');
  const courseId = readId(body.courseId, 'courseId');
  if (conceptId !== null) {
    const topicCourseId = courseIdOfConcept(conceptId);
    if (topicCourseId === null) throw new RequestError('Topic not found.', 404);
    return { conceptId, courseId: topicCourseId };
  }
  if (courseId !== null && !getCourse(courseId)) throw new RequestError('Course not found.', 404);
  return { conceptId, courseId };
}

function readDay(value, name) {
  if (value !== undefined && !isValidDate(value)) {
    throw new RequestError(`${name} must be a real date written as YYYY-MM-DD.`);
  }
  return value;
}

// POST /sessions — save study time
router.post('/', (req, res) => {
  try {
    const session = {
      startedAt: readStart(req.body.startedAt),
      seconds: readSeconds(req.body.seconds),
      studiedOn: resolveToday(req.body.today),
      ...readSubject(req.body),
    };
    res.status(201).json(saveSession(session));
  } catch (err) {
    sendError(res, err, 'POST /sessions error', 'Failed to save your study time.');
  }
});

// GET /sessions?from=&to= — study time, both days included
router.get('/', (req, res) => {
  try {
    res.json(listSessions({ from: readDay(req.query.from, 'from'), to: readDay(req.query.to, 'to') }));
  } catch (err) {
    sendError(res, err, 'GET /sessions error', 'Failed to load your study time.');
  }
});

// DELETE /sessions/:id
router.delete('/:id', (req, res) => {
  try {
    if (!deleteSession(req.params.id)) throw new RequestError('Session not found.', 404);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /sessions error', 'Failed to delete this session.');
  }
});

module.exports = router;
