const express = require('express');
const { getPreferences } = require('../db/preferences');
const { sendError } = require('../lib/errors');

const router = express.Router();

router.get('/', (req, res) => {
  try {
    const prefs = getPreferences();
    if (!prefs) {
      return res.status(404).json({ error: 'No preferences found.' });
    }
    res.json(prefs);
  } catch (err) {
    sendError(res, err, 'Preferences error', 'Failed to read preferences.');
  }
});

module.exports = router;
