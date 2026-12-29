const express = require('express');
const { getPlanEntries, getAssessmentRows, getOpenDatedTodos } = require('../db/calendar');
const { parseInclude, buildIcsCalendar } = require('../services/icsFile');
const { sendError } = require('../lib/errors');

const router = express.Router();

// GET /calendar/studyos.ics?include=plan,exams,todos — RFC 5545 calendar feed
router.get('/studyos.ics', (req, res) => {
  try {
    const include = parseInclude(req.query.include);
    const planEntries = include.has('plan') ? getPlanEntries() : [];
    const assessmentRows = include.has('exams') ? getAssessmentRows() : [];
    const todos = include.has('todos') ? getOpenDatedTodos() : [];
    const body = buildIcsCalendar({ include, planEntries, assessmentRows, todos });
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';

    res.set({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `${disposition}; filename="studyos.ics"`,
      'Cache-Control': 'no-cache',
    });
    res.send(body);
  } catch (err) {
    sendError(res, err, 'GET /calendar/studyos.ics error', 'Failed to build calendar feed.');
  }
});

module.exports = router;
