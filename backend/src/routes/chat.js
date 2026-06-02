const express = require('express');
const fs = require('fs');
const path = require('path');
const { chatSetup, chatReschedule } = require('../services/gemini');
const { generateSchedule } = require('../services/scheduler');

const router = express.Router();

const VALID_ROLES = new Set(['user', 'model']);

function dataDir() {
  return process.env.DATA_DIR || path.join(process.cwd(), 'data');
}

function prefsFilePath() {
  const base = dataDir();
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, 'preferences.json');
}

function schedulePath() {
  return path.join(dataDir(), 'schedule.json');
}

function coursesDir() {
  return path.join(dataDir(), 'courses');
}

function readPrefs(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function buildScheduleSummary(schedule) {
  const dates = Object.keys(schedule).sort();
  const total = Object.values(schedule).reduce((s, tasks) => s + tasks.length, 0);
  const today = new Date().toISOString().split('T')[0];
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

function readAllCourses() {
  const cd = coursesDir();
  if (!fs.existsSync(cd)) return [];
  return fs
    .readdirSync(cd)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(cd, f), 'utf8')));
}

function writeScheduleAtomic(schedule) {
  const p = schedulePath();
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(schedule, null, 2));
  fs.renameSync(tmp, p);
}

function computeDiff(oldSchedule, newSchedule) {
  const oldTotal = Object.values(oldSchedule).reduce((s, t) => s + t.length, 0);
  const newTotal = Object.values(newSchedule).reduce((s, t) => s + t.length, 0);
  const newDates = Object.keys(newSchedule).sort();
  return {
    oldTotal,
    newTotal,
    newRange:
      newDates.length > 0 ? { start: newDates[0], end: newDates[newDates.length - 1] } : null,
  };
}

// NOTE: concurrent POSTs could race on the read-modify-write below.
// Acceptable for a local single-user app.
router.post('/', async (req, res) => {
  try {
    const { messages, course, mode } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages must be a non-empty array.' });
    }

    for (const msg of messages) {
      if (typeof msg.content !== 'string' || !VALID_ROLES.has(msg.role)) {
        return res
          .status(400)
          .json({ error: 'Each message must have a valid role and string content.' });
      }
    }

    if (mode === 'reschedule') {
      const prefsPath = prefsFilePath();
      if (!fs.existsSync(prefsPath)) {
        return res
          .status(400)
          .json({ error: 'No preferences found. Complete setup first.' });
      }

      const prefs = readPrefs(prefsPath);
      const schedPath = schedulePath();
      const oldSchedule = fs.existsSync(schedPath)
        ? JSON.parse(fs.readFileSync(schedPath, 'utf8'))
        : {};
      const summary = buildScheduleSummary(oldSchedule);

      const result = await chatReschedule(messages, prefs, summary);

      if (result.action === 'update_preferences' && result.preferenceUpdates) {
        const mergedModes = { ...prefs.courseModes, ...result.preferenceUpdates.courseModes };
        const newPrefs = { ...result.preferenceUpdates, courseModes: mergedModes };

        const tmpPath = prefsPath + '.tmp';
        fs.writeFileSync(tmpPath, JSON.stringify(newPrefs, null, 2));
        fs.renameSync(tmpPath, prefsPath);

        const todayStr = new Date().toISOString().split('T')[0];
        const courses = readAllCourses();
        const newSchedule = generateSchedule(courses, newPrefs, todayStr);
        writeScheduleAtomic(newSchedule);
        result.diff = computeDiff(oldSchedule, newSchedule);
      } else if (result.action === 'reschedule') {
        const fromDate =
          result.rescheduleFromDate || new Date().toISOString().split('T')[0];
        const courses = readAllCourses();
        const newSchedule = generateSchedule(courses, prefs, fromDate);
        writeScheduleAtomic(newSchedule);
        result.diff = computeDiff(oldSchedule, newSchedule);
      }

      return res.json(result);
    }

    // ── Setup mode (existing behaviour) ─────────────────────────────────────
    const prefsPath = prefsFilePath();
    const existingPrefs = fs.existsSync(prefsPath) ? readPrefs(prefsPath) : null;

    const geminiResult = await chatSetup(messages, course || null, existingPrefs);

    if (geminiResult.preferences) {
      const mergedCourseModes = existingPrefs?.courseModes
        ? { ...existingPrefs.courseModes, ...geminiResult.preferences.courseModes }
        : geminiResult.preferences.courseModes;

      const toWrite = { ...geminiResult.preferences, courseModes: mergedCourseModes };

      const tmpPath = prefsPath + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(toWrite, null, 2));
      fs.renameSync(tmpPath, prefsPath);
    }

    res.json(geminiResult);
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: 'Chat failed.' });
  }
});

module.exports = router;
