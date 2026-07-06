const express = require('express');
const fs = require('fs');
const path = require('path');
const { settingsFilePath } = require('../lib/paths');

const router = express.Router();

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFilePath(), 'utf8'));
  } catch {
    return {};
  }
}

function writeSettingsAtomic(settings) {
  const p = settingsFilePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmpPath = p + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(settings, null, 2));
  fs.renameSync(tmpPath, p);
}

// GET /settings — whether a Gemini key is configured and the model override.
// Never returns the raw key.
router.get('/', (req, res) => {
  try {
    const settings = readSettings();
    res.json({
      hasGeminiKey: Boolean(settings.geminiApiKey && settings.geminiApiKey.trim()),
      model: settings.model || null,
    });
  } catch (err) {
    console.error('GET /settings error:', err);
    res.status(500).json({ error: 'Failed to read settings.' });
  }
});

// PUT /settings — save the Gemini API key (required) and an optional model
// override. Merges into existing settings rather than overwriting them.
router.put('/', (req, res) => {
  try {
    const { geminiApiKey, model } = req.body;

    if (typeof geminiApiKey !== 'string' || !geminiApiKey.trim()) {
      return res.status(400).json({ error: 'geminiApiKey is required.' });
    }

    const settings = readSettings();
    settings.geminiApiKey = geminiApiKey.trim();
    if (typeof model === 'string' && model.trim()) {
      settings.model = model.trim();
    }

    writeSettingsAtomic(settings);

    res.json({ hasGeminiKey: true, model: settings.model || null });
  } catch (err) {
    console.error('PUT /settings error:', err);
    res.status(500).json({ error: 'Failed to save settings.' });
  }
});

module.exports = router;
