const { getDb, transaction } = require('./index');

// Study mode lives on each course, but the API still exposes it as
// preferences.courseModes, so it is assembled from the courses table here.
function getPreferences() {
  const db = getDb();
  const row = db.prepare('SELECT available_days, daily_hours FROM preferences WHERE id = 1').get();
  if (!row) return null;

  const courseModes = {};
  const courses = db.prepare('SELECT id, mode FROM courses WHERE mode IS NOT NULL ORDER BY id');
  for (const course of courses.all()) courseModes[course.id] = course.mode;

  return {
    availableDays: JSON.parse(row.available_days),
    dailyHours: row.daily_hours,
    courseModes,
  };
}

// Modes for unknown courses are ignored; courses missing from courseModes
// keep the mode they have.
function savePreferences({ availableDays, dailyHours, courseModes = {} }) {
  const db = getDb();
  transaction(() => {
    db.prepare(
      `INSERT INTO preferences (id, available_days, daily_hours) VALUES (1, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         available_days = excluded.available_days, daily_hours = excluded.daily_hours`
    ).run(JSON.stringify(availableDays), dailyHours);

    const setMode = db.prepare('UPDATE courses SET mode = ? WHERE id = ?');
    for (const [courseId, mode] of Object.entries(courseModes)) {
      setMode.run(mode ?? null, courseId);
    }
  });
  return getPreferences();
}

module.exports = { getPreferences, savePreferences };
