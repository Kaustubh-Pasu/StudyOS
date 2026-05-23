const express = require('express');
const fs = require('fs');
const path = require('path');
const { chatSetup } = require('../services/gemini');

const router = express.Router();

const VALID_ROLES = new Set(['user', 'model']);

function prefsFilePath() {
  const base = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, 'preferences.json');
}

function readPrefs(prefsPath) {
  try {
    return JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
  } catch {
    // Treat a missing or corrupt file as "no preferences yet"
    return null;
  }
}

// NOTE: concurrent POSTs could race on the read-modify-write below.
// Acceptable for a local single-user app; a mutex or DB would be needed for multi-user.
router.post('/', async (req, res) => {
  try {
    const { messages, course } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages must be a non-empty array.' });
    }

    for (const msg of messages) {
      if (typeof msg.content !== 'string' || !VALID_ROLES.has(msg.role)) {
        return res.status(400).json({ error: 'Each message must have a valid role and string content.' });
      }
    }

    const prefsPath = prefsFilePath();
    const existingPrefs = fs.existsSync(prefsPath) ? readPrefs(prefsPath) : null;

    const result = await chatSetup(messages, course || null, existingPrefs);

    if (result.preferences) {
      const mergedCourseModes = existingPrefs?.courseModes
        ? { ...existingPrefs.courseModes, ...result.preferences.courseModes }
        : result.preferences.courseModes;

      const toWrite = { ...result.preferences, courseModes: mergedCourseModes };

      // Atomic write: write to .tmp then rename to avoid partial reads on crash
      const tmpPath = prefsPath + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(toWrite, null, 2));
      fs.renameSync(tmpPath, prefsPath);
    }

    res.json(result);
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: 'Chat failed.' });
  }
});

module.exports = router;
