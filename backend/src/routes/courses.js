const express = require('express');
const { listCourses, getCourse } = require('../db/courses');
const { removeCourse } = require('../services/planner');
const { isValidDate } = require('../lib/dates');
const { resolveToday } = require('../lib/today');
const { sendError } = require('../lib/errors');
const { isValidCourseId } = require('../lib/paths');

const router = express.Router();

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

// GET /courses/:id — the full course (modules, concepts, assessment dates)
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
    res.json(course);
  } catch (err) {
    sendError(res, err, 'GET /courses/:id error', 'Failed to read course.');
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

module.exports = router;
