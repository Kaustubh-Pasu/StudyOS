const os = require('os');
const fs = require('fs');
const path = require('path');
const { closeDb } = require('../../db');

// Gives every test its own empty data folder and closes the database after it.
// Call once at the top of a test file; returns a function for the folder path.
function useTempData() {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-test-'));
    process.env.DATA_DIR = dir;
  });

  afterEach(() => {
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return () => dir;
}

module.exports = { useTempData };
