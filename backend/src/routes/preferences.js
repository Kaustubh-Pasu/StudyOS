const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

function prefsFilePath() {
  const base = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  return path.join(base, 'preferences.json');
}

router.get('/', (req, res) => {
  try {
    const prefsPath = prefsFilePath();
    if (!fs.existsSync(prefsPath)) {
      return res.status(404).json({ error: 'No preferences found.' });
    }
    let prefs;
    try {
      prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    } catch {
      return res.status(404).json({ error: 'No preferences found.' });
    }
    res.json(prefs);
  } catch (err) {
    console.error('Preferences error:', err);
    res.status(500).json({ error: 'Failed to read preferences.' });
  }
});

module.exports = router;
