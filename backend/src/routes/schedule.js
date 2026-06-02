const express = require('express');
const fs = require('fs');
const path = require('path');
const { generateSchedule } = require('../services/scheduler');

const router = express.Router();

function dataDir() {
  return process.env.DATA_DIR || path.join(process.cwd(), 'data');
}

function schedulePath() {
  return path.join(dataDir(), 'schedule.json');
}

function prefsPath() {
  return path.join(dataDir(), 'preferences.json');
}

function coursesDir() {
  return path.join(dataDir(), 'courses');
}

function readJSON(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

// GET /schedule — return the current schedule
router.get('/', (req, res) => {
  try {
    const p = schedulePath();
    if (!fs.existsSync(p)) {
      return res.status(404).json({ error: 'No schedule found. Generate one first.' });
    }
    res.json(readJSON(p));
  } catch (err) {
    console.error('GET /schedule error:', err);
    res.status(500).json({ error: 'Failed to read schedule.' });
  }
});

// POST /schedule/generate — build and persist a fresh schedule
router.post('/generate', (req, res) => {
  try {
    const pp = prefsPath();
    if (!fs.existsSync(pp)) {
      return res.status(400).json({ error: 'No preferences found. Complete setup first.' });
    }

    const cd = coursesDir();
    if (!fs.existsSync(cd)) {
      return res.status(400).json({ error: 'No courses found. Upload a syllabus first.' });
    }

    const prefs = readJSON(pp);

    const courses = fs
      .readdirSync(cd)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJSON(path.join(cd, f)));

    if (courses.length === 0) {
      return res.status(400).json({ error: 'No courses found. Upload a syllabus first.' });
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const schedule = generateSchedule(courses, prefs, todayStr);

    const taskCount = Object.values(schedule).reduce((sum, tasks) => sum + tasks.length, 0);
    const daysCount = Object.keys(schedule).length;

    // Atomic write
    const tmpPath = schedulePath() + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(schedule, null, 2));
    fs.renameSync(tmpPath, schedulePath());

    res.json({ ok: true, taskCount, daysCount });
  } catch (err) {
    console.error('POST /schedule/generate error:', err);
    res.status(500).json({ error: 'Failed to generate schedule.' });
  }
});

// PATCH /schedule/complete — mark a specific task as complete
router.patch('/complete', (req, res) => {
  try {
    const { date, taskId } = req.body;
    if (!date || !taskId) {
      return res.status(400).json({ error: 'date and taskId are required.' });
    }

    const p = schedulePath();
    if (!fs.existsSync(p)) {
      return res.status(404).json({ error: 'No schedule found.' });
    }

    const schedule = readJSON(p);

    if (!schedule[date]) {
      return res.status(404).json({ error: `No tasks found for date ${date}.` });
    }

    const task = schedule[date].find((t) => t.id === taskId);
    if (!task) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    task.completed = true;

    const tmpPath = p + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(schedule, null, 2));
    fs.renameSync(tmpPath, p);

    res.json({ ok: true });
  } catch (err) {
    console.error('PATCH /schedule/complete error:', err);
    res.status(500).json({ error: 'Failed to update task.' });
  }
});

module.exports = router;
