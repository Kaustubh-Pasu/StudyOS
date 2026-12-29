const express = require('express');
const { listGrades, replaceCourseGrades } = require('../db/grades');
const { standing, checkGradesInput } = require('../services/gradeMath');
const { isValidCourseId } = require('../lib/paths');
const { sendError } = require('../lib/errors');

const router = express.Router();

function withStanding(courseGrades) {
  return {
    ...courseGrades,
    standing: standing(courseGrades.items, courseGrades.target),
  };
}

// GET /grades — every course's target, grade items and standing
router.get('/', (_req, res) => {
  try {
    res.json(listGrades().map(withStanding));
  } catch (err) {
    sendError(res, err, 'GET /grades error', 'Failed to load grades.');
  }
});

// PUT /grades/:courseId — replace a course's target and grade items, keeping valid ids
router.put('/:courseId', (req, res) => {
  try {
    const { courseId } = req.params;
    if (!isValidCourseId(courseId)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }
    const validated = checkGradesInput(req.body);
    const saved = replaceCourseGrades(courseId, validated);
    if (!saved) {
      return res.status(404).json({ error: 'Course not found.' });
    }
    res.json(withStanding(saved));
  } catch (err) {
    sendError(res, err, 'PUT /grades/:courseId error', 'Failed to save grades. Nothing was changed.');
  }
});

module.exports = router;
