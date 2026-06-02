const fs = require('fs');
const path = require('path');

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

module.exports = { dataDir, prefsFilePath, schedulePath, coursesDir };
