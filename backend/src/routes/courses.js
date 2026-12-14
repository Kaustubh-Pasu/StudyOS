const express = require('express');
const { listCourses, getCourse } = require('../db/courses');
const { removeCourse } = require('../services/planner');
const { describeCourse, saveOutline } = require('../services/courseEditor');
const { isValidDate } = require('../lib/dates');
const { resolveToday } = require('../lib/today');
const { RequestError, sendError } = require('../lib/errors');
const { isValidCourseId } = require('../lib/paths');

const router = express.Router();

const UNREADABLE = 'Could not read this request.';

function countOf(modules, field) {
  return modules.reduce((sum, m) => sum + m[field].length, 0);
}

// The soonest assessment on or after `today` across a course's modules, or
// null if there is none. A syllabus can give text such as "TBD" as a date.
function nextAssessment(course, today) {
  return (
    course.modules
      .flatMap((m) => m.assessmentDates)
      .filter((a) => isValidDate(a.date) && a.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0] || null
  );
}

function summarize(course, today) {
  return {
    id: course.id,
    name: course.name,
    moduleCount: course.modules.length,
    conceptCount: countOf(course.modules, 'concepts'),
    assessmentCount: countOf(course.modules, 'assessmentDates'),
    nextAssessment: nextAssessment(course, today),
    createdAt: course.createdAt,
    confirmedAt: course.confirmedAt,
  };
}

// GET /courses?today= — one summary per course
router.get('/', (req, res) => {
  try {
    const today = resolveToday(req.query.today);
    res.json(listCourses().map((course) => summarize(course, today)));
  } catch (err) {
    sendError(res, err, 'GET /courses error', 'Failed to read courses.');
  }
});

// GET /courses/:id — the full course, with what the editor needs to save it
router.get('/:id', (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidCourseId(id)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }
    const course = getCourse(id);
    if (!course) {
      return res.status(404).json({ error: 'Course not found.' });
    }
    res.json(describeCourse(course));
  } catch (err) {
    sendError(res, err, 'GET /courses/:id error', 'Failed to read course.');
  }
});

// PUT /courses/:id/outline — save the editor's whole outline and update the plan.
// An outline can be larger than the app-wide JSON limit, so this route has its
// own parser and the router is mounted before the app-wide one.
router.put('/:id/outline', express.json({ limit: '1mb' }), (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidCourseId(id)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }
    if (!req.is('application/json')) throw new RequestError(UNREADABLE);
    res.json(saveOutline(id, req.body, resolveToday(req.body.today)));
  } catch (err) {
    sendError(res, err, 'PUT /courses/:id/outline error', 'Failed to save this course. Nothing was changed.');
  }
});

// DELETE /courses/:id?today= — remove a course and replan the rest, keeping
// finished work.
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidCourseId(id)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }
    const today = resolveToday(req.query.today);
    if (!removeCourse(id, today)) {
      return res.status(404).json({ error: 'Course not found.' });
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'DELETE /courses/:id error', 'Failed to delete course.');
  }
});

// A body the parser could not read.
router.use((err, _req, res, _next) => {
  const problem =
    err.type === 'entity.too.large'
      ? new RequestError('This course is too big to save.', 413)
      : new RequestError(UNREADABLE);
  sendError(res, problem);
});

module.exports = router;
