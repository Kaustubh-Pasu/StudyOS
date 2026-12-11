const express = require('express');
const { chatSetup, chatReschedule } = require('../services/ai');
const { ProviderError } = require('../services/providers/errors');
const { reschedule } = require('../services/planner');
const { getPreferences, savePreferences } = require('../db/preferences');
const { getSchedule } = require('../db/plan');
const { resolveToday } = require('../lib/today');
const { RequestError, sendError } = require('../lib/errors');

const router = express.Router();

const VALID_ROLES = new Set(['user', 'model']);

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new RequestError('messages must be a non-empty array.');
  }
  for (const msg of messages) {
    if (typeof msg.content !== 'string' || !VALID_ROLES.has(msg.role)) {
      throw new RequestError('Each message must have a valid role and string content.');
    }
  }
}

// What the AI is told about the current plan: finished tasks count, and the
// next seven planned days start from `today`.
function buildScheduleSummary(schedule, today) {
  const dates = Object.keys(schedule).sort();
  const total = Object.values(schedule).reduce((sum, tasks) => sum + tasks.length, 0);
  const upcoming = dates
    .filter((d) => d >= today)
    .slice(0, 7)
    .map((d) => ({ date: d, taskCount: schedule[d].length }));
  return {
    totalTasks: total,
    dateRange: dates.length > 0 ? { start: dates[0], end: dates[dates.length - 1] } : null,
    upcoming,
  };
}

async function handleReschedule(messages, today) {
  const prefs = getPreferences();
  if (!prefs) throw new RequestError('No preferences found. Complete setup first.');
  const summary = buildScheduleSummary(getSchedule() ?? {}, today);

  const result = await chatReschedule(messages, prefs, summary);

  // The AI call can take a while, so everything the plan depends on is read
  // again inside reschedule(), after the answer arrives.
  if (result.action === 'update_preferences' && result.preferenceUpdates) {
    Object.assign(result, reschedule(result.preferenceUpdates, today));
  } else if (result.action === 'reschedule') {
    Object.assign(result, reschedule(null, today));
  }
  return result;
}

async function handleSetup(messages, course) {
  const result = await chatSetup(messages, course || null, getPreferences());
  if (result.preferences) {
    savePreferences({ ...result.preferences, courseModes: result.preferences.courseModes ?? {} });
  }
  return result;
}

router.post('/', async (req, res) => {
  try {
    const { messages, course, mode } = req.body;
    const today = resolveToday(req.body.today);
    validateMessages(messages);

    const result =
      mode === 'reschedule' ? await handleReschedule(messages, today) : await handleSetup(messages, course);
    res.json(result);
  } catch (err) {
    if (err instanceof ProviderError) {
      console.error('Chat error:', err);
      return res.status(err.status).json({ error: err.message });
    }
    sendError(res, err, 'Chat error', 'Chat failed.');
  }
});

module.exports = router;
