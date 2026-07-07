const express = require('express');
const fs = require('fs');
const path = require('path');
const { generateSchedule } = require('../services/scheduler');
const { prefsFilePath, schedulePath, coursesDir, isValidCourseId } = require('../lib/paths');

const router = express.Router();

function readJSON(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJSONAtomic(filePath, data) {
  const tmpPath = filePath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, filePath);
}

function courseFilePath(id) {
  return path.join(coursesDir(), `${id}.json`);
}

// Read every course JSON in coursesDir(), skipping files that don't exist,
// aren't valid JSON, or otherwise fail to read — one bad file should not take
// down the whole courses list or block a delete's schedule regeneration.
function readAllCourses() {
  const cd = coursesDir();
  if (!fs.existsSync(cd)) return [];
  return fs
    .readdirSync(cd)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      try {
        return readJSON(path.join(cd, f));
      } catch (err) {
        console.error(`GET /courses: skipping unreadable file ${f}:`, err.message);
        return null;
      }
    })
    .filter((course) => course !== null);
}

// Today as a local YYYY-MM-DD string. Matches how the frontend derives "today"
// (local date parts); avoids the off-by-one that `toISOString()` (UTC) causes
// for users west of UTC during the last hours of their local day.
function localToday() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// The soonest assessment on or after `todayStr` across a course's modules, or
// null if the course has no upcoming dated assessments.
function nextAssessment(course, todayStr) {
  return (course.modules || [])
    .flatMap((m) => m.assessmentDates || [])
    .filter((a) => a && a.date && a.date >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

// GET /courses — one summary per course file
router.get('/', (req, res) => {
  try {
    const todayStr = localToday();
    const summaries = readAllCourses().map((course) => {
      const modules = course.modules || [];
      const conceptCount = modules.reduce((sum, m) => sum + (m.concepts?.length || 0), 0);
      const assessmentCount = modules.reduce(
        (sum, m) => sum + (m.assessmentDates?.length || 0),
        0
      );
      return {
        id: course.id,
        name: course.name,
        moduleCount: modules.length,
        conceptCount,
        assessmentCount,
        nextAssessment: nextAssessment(course, todayStr),
        createdAt: course.createdAt,
        confirmedAt: course.confirmedAt,
      };
    });
    res.json(summaries);
  } catch (err) {
    console.error('GET /courses error:', err);
    res.status(500).json({ error: 'Failed to read courses.' });
  }
});

// GET /courses/:id — the full course JSON (modules, concepts, assessment dates)
router.get('/:id', (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidCourseId(id)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }
    const filePath = courseFilePath(id);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Course not found.' });
    }
    res.json(readJSON(filePath));
  } catch (err) {
    console.error('GET /courses/:id error:', err);
    res.status(500).json({ error: 'Failed to read course.' });
  }
});

// DELETE /courses/:id — remove a course, drop its courseMode, and regenerate
// the schedule from the remaining courses (preserving completed work).
router.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidCourseId(id)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }

    const filePath = courseFilePath(id);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    fs.unlinkSync(filePath);

    const pp = prefsFilePath();
    if (fs.existsSync(pp)) {
      const prefs = readJSON(pp);
      if (prefs.courseModes) {
        delete prefs.courseModes[id];
      }
      writeJSONAtomic(pp, prefs);

      const remaining = readAllCourses();
      const sp = schedulePath();

      if (remaining.length === 0) {
        if (fs.existsSync(sp)) fs.rmSync(sp);
      } else {
        const prevSchedule = fs.existsSync(sp) ? readJSON(sp) : null;
        const todayStr = new Date().toISOString().split('T')[0];
        const newSchedule = generateSchedule(remaining, prefs, todayStr, prevSchedule);
        writeJSONAtomic(sp, newSchedule);
      }
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /courses/:id error:', err);
    res.status(500).json({ error: 'Failed to delete course.' });
  }
});

module.exports = router;
