const { addDays, WEEKDAYS, weekdayName } = require('../lib/dates');
const { conceptMinutes } = require('./scheduler');

const HISTORY_DAYS = 26 * 7;

function dailyHistory(activity, today) {
  const byDate = new Map(activity.map((day) => [day.date, day]));
  return Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const date = addDays(today, index + 1 - HISTORY_DAYS);
    const { seconds = 0, topics = 0, reviews = 0 } = byDate.get(date) ?? {};
    return { date, seconds, topics, reviews };
  });
}

// Use the same Sunday start as the week in Schedule.
function weekTotals(days, today) {
  const start = addDays(today, -WEEKDAYS.indexOf(weekdayName(today)));
  const previous = addDays(start, -7);
  const week = { seconds: 0, previousSeconds: 0, topics: 0, reviews: 0 };
  for (const day of days) {
    if (day.date >= start) {
      week.seconds += day.seconds;
      week.topics += day.topics;
      week.reviews += day.reviews;
    } else if (day.date >= previous) {
      week.previousSeconds += day.seconds;
    }
  }
  return week;
}

function streaks(activity, availableDays, today) {
  const studyDays = new Set(WEEKDAYS.filter((day) => availableDays?.includes(day)));
  // Even a gap of several years only needs checking up to the next study day.
  function missedDayBetween(last, next) {
    for (let date = addDays(last, 1); date < next; date = addDays(date, 1)) {
      if (!studyDays.size || studyDays.has(weekdayName(date))) return true;
    }
    return false;
  }

  let current = 0;
  let best = 0;
  let last;
  for (const { date } of activity) {
    if (last && missedDayBetween(last, date)) current = 0;
    current += 1;
    best = Math.max(current, best);
    last = date;
  }
  // An unfinished day can still become a study day.
  if (last && last < today && missedDayBetween(last, today)) current = 0;
  return { current, best };
}

function courseProgress(courses, topics) {
  const byCourse = new Map(courses.map((course) => [
    course.courseId, { ...course, topicsDone: 0, topicsTotal: 0 },
  ]));
  for (const topic of topics) {
    const course = byCourse.get(topic.courseId);
    course.topicsTotal += 1;
    if (topic.finishedOn) course.topicsDone += 1;
  }
  return [...byCourse.values()];
}

function studyPace(topics) {
  let recorded = 0;
  let planned = 0;
  let count = 0;
  for (const { finishedOn, seconds, difficulty } of topics) {
    if (!finishedOn || seconds < 5 * 60) continue;
    recorded += seconds;
    planned += conceptMinutes(difficulty) * 60;
    count += 1;
  }
  return { ratio: count >= 3 ? recorded / planned : null, topics: count };
}

function dueNextSevenDays(due, topics, today) {
  const counts = new Map(Array.from({ length: 7 }, (_, index) => [addDays(today, index), 0]));
  function add(date, count) {
    const day = date < today ? today : date;
    if (counts.has(day)) counts.set(day, counts.get(day) + count);
  }

  for (const { date, count } of due) add(date, count);
  // Recall creates these cards on the first queue read. Forecast them without
  // writing anything, even if the student hasn't opened Recall yet.
  for (const topic of topics) {
    if (topic.finishedOn && !topic.hasTopicCard) add(addDays(topic.finishedOn, 1), 1);
  }
  return Array.from(counts, ([date, count]) => ({ date, count }));
}

function recallSummary(activity, due7) {
  const reviews = activity.reduce((sum, day) => sum + day.reviews, 0);
  const missed = activity.reduce((sum, day) => sum + day.missed, 0);
  return { reviews, remembered: reviews ? (reviews - missed) / reviews : null, due7 };
}

function weakestTopics(topics, courses) {
  const names = new Map(courses.map((course) => [course.courseId, course.courseName]));
  return topics
    .filter((topic) => topic.lapses > 0)
    .sort((a, b) => b.lapses - a.lapses)
    .slice(0, 5)
    .map(({ conceptId, conceptName, courseId, lapses }) => ({
      conceptId, conceptName, courseId, courseName: names.get(courseId), lapses,
    }));
}

function buildInsights({ activity, availableDays, courses, topics, due }, today) {
  const days = dailyHistory(activity, today);
  return {
    week: weekTotals(days, today),
    days,
    courses: courseProgress(courses, topics),
    recall: recallSummary(activity, dueNextSevenDays(due, topics, today)),
    pace: studyPace(topics),
    weakest: weakestTopics(topics, courses),
    streak: streaks(activity, availableDays, today),
  };
}

module.exports = { buildInsights };
