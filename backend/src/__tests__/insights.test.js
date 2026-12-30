const crypto = require('crypto');
const express = require('express');
const request = require('supertest');
const { useTempData } = require('./helpers/tempData');
const { getDb, transaction } = require('../db');
const { createCourse } = require('../db/courses');
const { addProgress, reopenConcept } = require('../db/plan');
const { savePreferences } = require('../db/preferences');
const { addDays } = require('../lib/dates');
const insightsRouter = require('../routes/insights');

useTempData();
const app = express();
app.use('/insights', insightsRouter);

const TODAY = '2026-07-07'; // Tuesday

async function insights(today = TODAY) {
  const response = await request(app).get('/insights').query({ today }).expect(200);
  return response.body;
}

function course(count, id = 'bio') {
  const concepts = Array.from({ length: count }, (_, index) => ({
    name: `Topic ${index + 1}`, difficulty: Math.min(index + 1, 5),
  }));
  const saved = createCourse({
    id, name: id.toUpperCase(), modules: [{ name: 'Unit', concepts, assessmentDates: [] }],
  });
  return saved.modules[0].concepts.map((topic) => topic.id);
}

function finish(conceptId, finishedOn = TODAY) {
  addProgress(conceptId, { finished: { plannedOn: '2026-06-01', position: 0, finishedOn } });
}

function session(date, seconds, conceptId = null, courseId = conceptId ? 'bio' : null) {
  getDb().prepare(
    'INSERT INTO sessions (id, course_id, concept_id, started_at, studied_on, seconds) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(crypto.randomUUID(), courseId, conceptId, `${date}T00:00:00Z`, date, seconds);
}

function card(conceptId, date, kind = 'card', lapses = 0) {
  const id = crypto.randomUUID();
  getDb().prepare(
    `INSERT INTO cards (id, concept_id, kind, front, back, created_on, due_on, interval_days, ease, reps, lapses)
     VALUES (?, ?, ?, 'Question', 'Answer', '2026-06-01', ?, 1, 2.5, 0, ?)`
  ).run(id, conceptId, kind, date, lapses);
  return id;
}

function review(cardId, date, rating) {
  getDb().prepare('INSERT INTO reviews (card_id, reviewed_on, rating) VALUES (?, ?, ?)').run(cardId, date, rating);
}

describe('GET /insights', () => {
  it('rejects a day that does not exist', async () => {
    const response = await request(app).get('/insights?today=2026-02-29').expect(400);
    expect(response.body.error).toMatch(/YYYY-MM-DD/);
  });

  it('fills both calendars, including leap day, without inventing a pace or a recall rate', async () => {
    const today = '2024-03-01';
    const days = Array.from({ length: 182 }, (_, index) => ({
      date: addDays(today, index - 181), seconds: 0, topics: 0, reviews: 0,
    }));
    const due7 = Array.from({ length: 7 }, (_, index) => ({ date: addDays(today, index), count: 0 }));
    expect(await insights(today)).toEqual({
      week: { seconds: 0, previousSeconds: 0, topics: 0, reviews: 0 },
      days, courses: [], recall: { reviews: 0, remembered: null, due7 },
      pace: { ratio: null, topics: 0 }, weakest: [], streak: { current: 0, best: 0 },
    });
  });

  it('compares calendar weeks by study and finish date, including time without a course', async () => {
    const [first, second] = course(2);
    course(0, 'art');
    finish(first, '2026-07-05');
    session('2026-06-27', 100);
    session('2026-06-28', 200);
    session('2026-07-04', 300, null, 'bio');
    session('2026-07-05', 400, first);
    session('2026-07-05', 500, first);
    session(TODAY, 600);
    session('2026-07-08', 700, second);
    const result = await insights();
    expect(result.week).toEqual({ seconds: 1500, previousSeconds: 500, topics: 1, reviews: 0 });
    expect(result.days.at(-3)).toEqual({ date: '2026-07-05', seconds: 900, topics: 1, reviews: 0 });
    expect(result.courses).toEqual([
      { courseId: 'bio', courseName: 'BIO', seconds: 1200, topicsDone: 1, topicsTotal: 2 },
      { courseId: 'art', courseName: 'ART', seconds: 0, topicsDone: 0, topicsTotal: 0 },
    ]);
  });

  it('counts active days once, keeps a streak through days off and gives today a chance', async () => {
    savePreferences({ availableDays: ['Monday', 'Wednesday', 'Friday'], dailyHours: 1 });
    const [topic] = course(1);
    finish(topic, '2026-07-03');
    const id = card(topic, TODAY);
    session('2026-07-01', 60);
    session('2026-07-01', 60);
    session('2026-07-04', 60);
    review(id, '2026-07-06', 'hard');
    expect((await insights('2026-07-08')).streak).toEqual({ current: 4, best: 4 });
    expect((await insights('2026-07-09')).streak).toEqual({ current: 0, best: 4 });
    session('2026-07-09', 60);
    expect((await insights('2026-07-09')).streak).toEqual({ current: 1, best: 4 });
  });

  it('keeps streaks beyond the chart and counts every day before setup', async () => {
    transaction(() => {
      for (let i = 0; i < 190; i++) session(addDays(TODAY, -i), 60);
    });
    expect((await insights()).streak).toEqual({ current: 190, best: 190 });
    expect((await insights(addDays(TODAY, 2))).streak.current).toBe(0);
  });

  it('compares total recorded and planned time only after three finished topics reach five minutes', async () => {
    const [first, second, third, short, unfinished] = course(5);
    for (const topic of [first, second, third, short]) finish(topic);
    session(TODAY, 100, first);
    session(TODAY, 200, first);
    session(TODAY, 3600, second);
    session(TODAY, 299, short);
    session(TODAY, 8000, unfinished);
    card(first, TODAY);
    card(first, TODAY);
    expect((await insights()).pace).toEqual({ ratio: null, topics: 2 });
    session(TODAY, 9600, third);
    expect((await insights()).pace).toEqual({ ratio: 1.25, topics: 3 });
  });

  it('keeps past reviews, excludes reopened cards and forecasts missing topic cards without writing them', async () => {
    const [first, second, third] = course(3);
    finish(first, '2026-06-01');
    finish(second);
    finish(third);
    const id = card(first, '2026-07-13', 'topic', 1);
    card(first, '2026-07-14');
    card(first, '2026-07-03');
    card(second, TODAY);
    card(third, TODAY, 'topic');
    card(third, TODAY);
    reopenConcept(third);
    review(id, '2026-06-10', 'good');
    review(id, TODAY, 'again');
    review(id, TODAY, 'hard');
    review(id, TODAY, 'easy');
    review(id, '2026-07-08', 'again');
    const result = await insights();
    expect(result.recall.reviews).toBe(4);
    expect(result.recall.remembered).toBe(0.75);
    expect(result.week.reviews).toBe(3);
    expect(result.days.at(-1).reviews).toBe(3);
    expect(result.recall.due7.map((day) => day.count)).toEqual([2, 1, 0, 0, 0, 0, 1]);
    expect(getDb().prepare('SELECT COUNT(*) AS count FROM cards').get().count).toBe(6);
  });

  it('ranks five distinct topics by total lapses, skipping cards without misses', async () => {
    const topics = course(7);
    topics.forEach((topic, index) => {
      finish(topic);
      card(topic, TODAY, 'topic', index);
    });
    card(topics[1], TODAY, 'card', 8);
    session(TODAY, 600, topics[1]);
    session(TODAY, 700, topics[1]);
    const { weakest } = await insights();
    expect(weakest.map((topic) => topic.lapses)).toEqual([9, 6, 5, 4, 3]);
    expect(weakest[0]).toEqual({
      conceptId: topics[1], conceptName: 'Topic 2', courseId: 'bio', courseName: 'BIO', lapses: 9,
    });
  });
});
