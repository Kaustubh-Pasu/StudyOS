const express = require('express');
const { getSchedule, completeConcept, reopenConcept, moveConcept } = require('../db/plan');
const { rebuildPlan, getWarnings } = require('../services/planner');
const { conceptMinutes } = require('../services/scheduler');
const { resolveToday } = require('../lib/today');
const { sendError } = require('../lib/errors');
const { isValidDate } = require('../lib/dates');

const router = express.Router();

// Adds how long the plan allows for each task.
function withMinutes(schedule) {
  return Object.fromEntries(
    Object.entries(schedule).map(([date, tasks]) => [
      date,
      tasks.map((task) => ({ ...task, minutes: conceptMinutes(task.difficulty) })),
    ])
  );
}

// GET /schedule — planned and finished tasks by date
router.get('/', (req, res) => {
  try {
    const schedule = getSchedule();
    if (!schedule) {
      return res.status(404).json({ error: 'No schedule found. Generate one first.' });
    }
    res.json(withMinutes(schedule));
  } catch (err) {
    sendError(res, err, 'GET /schedule error', 'Failed to read schedule.');
  }
});

// GET /schedule/warnings?today= — assessments the saved plan cannot cover
router.get('/warnings', (req, res) => {
  try {
    res.json(getWarnings(resolveToday(req.query.today)));
  } catch (err) {
    sendError(res, err, 'GET /schedule/warnings error', 'Failed to check the plan.');
  }
});

// POST /schedule/generate — plan all unfinished work from today
router.post('/generate', (req, res) => {
  try {
    const today = resolveToday(req.body?.today);
    res.json({ ok: true, ...rebuildPlan(today) });
  } catch (err) {
    sendError(res, err, 'POST /schedule/generate error', 'Failed to generate schedule.');
  }
});

// PATCH /schedule/complete — mark a task finished, or not finished with
// `completed: false`. `date` is the day the
// browser showed it on; the task itself is found by id, since a rebuild may
// have moved it since.
router.patch('/complete', (req, res) => {
  try {
    const { date, taskId } = req.body;
    if (!date || !taskId) {
      return res.status(400).json({ error: 'date and taskId are required.' });
    }
    const today = resolveToday(req.body.today);
    const found = req.body.completed === false ? reopenConcept(taskId) : completeConcept(taskId, today);
    if (!found) {
      return res.status(404).json({ error: 'Task not found.' });
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'PATCH /schedule/complete error', 'Failed to update task.');
  }
});

// PATCH /schedule/move — do an unfinished task on another day, today at the earliest
router.patch('/move', (req, res) => {
  try {
    const { taskId, date } = req.body;
    const today = resolveToday(req.body.today);
    if (!taskId || !isValidDate(date) || date < today) {
      return res.status(400).json({ error: 'Choose a task, and a day that has not passed.' });
    }
    if (!moveConcept(taskId, date)) return res.status(404).json({ error: 'Task not found.' });
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'PATCH /schedule/move error', 'Failed to move task.');
  }
});

module.exports = router;
