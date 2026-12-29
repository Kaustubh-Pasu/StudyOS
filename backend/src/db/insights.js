const { getDb } = require('./index');
const { getPreferences } = require('./preferences');

// Keep the whole history for streaks, but bring back only one row per active day.
function activityByDay(today) {
  return getDb().prepare(
    `SELECT date, SUM(seconds) AS seconds, SUM(topics) AS topics,
            SUM(reviews) AS reviews, SUM(missed) AS missed
     FROM (
       SELECT studied_on AS date, seconds, 0 AS topics, 0 AS reviews, 0 AS missed FROM sessions
       UNION ALL
       SELECT finished_on, 0, 1, 0, 0 FROM completions
       UNION ALL
       SELECT reviewed_on, 0, 0, 1, rating = 'again' FROM reviews
     )
     WHERE date <= ?
     GROUP BY date ORDER BY date`
  ).all(today);
}

// A session can outlive its topic, or have only a course from the start.
function courseTotals(today) {
  return getDb().prepare(
    `SELECT courses.id AS courseId, courses.name AS courseName, COALESCE(SUM(seconds), 0) AS seconds
     FROM courses LEFT JOIN sessions ON sessions.course_id = courses.id AND studied_on <= ?
     GROUP BY courses.id ORDER BY seconds DESC, courses.name, courses.id`
  ).all(today);
}

// Sum time and lapses separately. Joining sessions directly to cards would
// count every minute once for each card on the topic.
function topicTotals(today) {
  return getDb().prepare(
    `SELECT concepts.id AS conceptId, concepts.name AS conceptName, modules.course_id AS courseId,
            difficulty, finished_on AS finishedOn, COALESCE(seconds, 0) AS seconds,
            COALESCE(lapses, 0) AS lapses, hasTopicCard
     FROM concepts JOIN modules ON modules.id = concepts.module_id
     LEFT JOIN completions ON completions.concept_id = concepts.id AND finished_on <= ?
     LEFT JOIN (
       SELECT concept_id, SUM(seconds) AS seconds FROM sessions
       WHERE studied_on <= ? GROUP BY concept_id
     ) AS times ON times.concept_id = concepts.id
     LEFT JOIN (
       SELECT concept_id, SUM(lapses) AS lapses, MAX(kind = 'topic') AS hasTopicCard
       FROM cards GROUP BY concept_id
     ) AS recall ON recall.concept_id = concepts.id
     ORDER BY modules.course_id, modules.position, concepts.position`
  ).all(today, today);
}

function cardsByDate(today) {
  return getDb().prepare(
    `SELECT due_on AS date, COUNT(*) AS count
     FROM cards JOIN completions USING (concept_id)
     WHERE finished_on <= ? GROUP BY due_on`
  ).all(today);
}

function readInsights(today) {
  return {
    availableDays: getPreferences()?.availableDays,
    activity: activityByDay(today),
    courses: courseTotals(today),
    topics: topicTotals(today),
    due: cardsByDate(today),
  };
}

module.exports = { readInsights };
