const fs = require('fs');
const path = require('path');
const {
  coursesDir,
  databasePath,
  prefsFilePath,
  schedulePath,
  settingsFilePath,
} = require('./paths');

// The files StudyOS keeps in its data folder. Anything else there belongs to
// the user and is never listed or removed.

// The JSON files in courses/, left by versions older than the database.
function oldCourseFiles() {
  const dir = coursesDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /\.json(\.tmp)?$/.test(name))
    .map((name) => path.join(dir, name));
}

// [{ name, bytes }] for the files that exist. courses/ is one entry.
function listDataFiles() {
  const single = [databasePath(), settingsFilePath(), prefsFilePath(), schedulePath()];
  const files = single
    .filter((file) => fs.existsSync(file))
    .map((file) => ({ name: path.basename(file), bytes: fs.statSync(file).size }));

  const courseFiles = oldCourseFiles();
  if (courseFiles.length > 0) {
    const bytes = courseFiles.reduce((sum, file) => sum + fs.statSync(file).size, 0);
    files.push({ name: 'courses/', bytes });
  }
  return files;
}

// Removes everything except the database: the AI settings and the files left by
// older versions. Returns the names of any that could not be removed.
function removeJsonFiles() {
  const single = [settingsFilePath(), prefsFilePath(), schedulePath()];
  const files = [...single, ...single.map((file) => `${file}.tmp`), ...oldCourseFiles()];

  const failed = [];
  for (const file of files) {
    try {
      fs.rmSync(file, { force: true });
    } catch (err) {
      console.error(`Could not remove ${path.basename(file)}:`, err.message);
      failed.push(path.basename(file));
    }
  }
  removeIfEmpty(coursesDir());
  return failed;
}

function removeIfEmpty(dir) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

module.exports = { listDataFiles, removeJsonFiles };
