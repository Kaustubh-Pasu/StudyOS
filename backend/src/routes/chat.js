const express = require('express');
const fs = require('fs');
const path = require('path');
const { chatSetup } = require('../services/gemini');

const router = express.Router();

function prefsFilePath() {
  const base = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, 'preferences.json');
}

router.post('/', async (req, res) => {
  try {
    const { messages, course } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages must be a non-empty array.' });
    }

    let existingPrefs = null;
    const prefsPath = prefsFilePath();
    if (fs.existsSync(prefsPath)) {
      existingPrefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    }

    const result = await chatSetup(messages, course || null, existingPrefs);

    if (result.preferences) {
      if (existingPrefs?.courseModes) {
        result.preferences.courseModes = {
          ...existingPrefs.courseModes,
          ...result.preferences.courseModes,
        };
      }
      fs.writeFileSync(prefsPath, JSON.stringify(result.preferences, null, 2));
    }

    res.json(result);
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: err.message || 'Chat failed.' });
  }
});

module.exports = router;
