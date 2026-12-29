const request = require('supertest');
const express = require('express');
const sessionsRouter = require('../routes/sessions');
const { getDb } = require('../db');
const { createCourse } = require('../db/courses');
const { secondsByConcept } = require('../db/sessions');
const { toLocalDate } = require('../lib/dates');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use(express.json());
app.use('/sessions', sessionsRouter);

const STARTED_AT = '2026-07-06T15:30:00.000Z';

function addCourse(id = 'cs101') {
  const course = createCourse({
    id,
    name: 'Data Structures',
    modules: [
      {
        name: 'Arrays',
        concepts: [{ name: 'Dynamic arrays', difficulty: 2 }, { name: 'Sorting', difficulty: 3 }],
        assessmentDates: [],
      },
    ],
  });
  return course.modules[0].concepts.map((concept) => concept.id);
}

function save(overrides = {}) {
  return request(app)
    .post('/sessions')
    .send({ conceptId: null, courseId: null, startedAt: STARTED_AT, seconds: 1500, today: '2026-07-06', ...overrides });
}

const list = async (query = '') => (await request(app).get(`/sessions${query}`)).body;

describe('POST /sessions', () => {
  it("saves time on a topic under the topic's own course", async () => {
    const [topic] = addCourse();
    addCourse('other');
    const res = await save({ conceptId: topic, courseId: 'other' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      courseId: 'cs101',
      conceptId: topic,
      startedAt: STARTED_AT,
      studiedOn: '2026-07-06',
      seconds: 1500,
    });
    expect(await list()).toEqual([res.body]);
  });

  it('saves time on a course, or on nothing in particular', async () => {
    addCourse();
    expect((await save({ courseId: 'cs101' })).body).toMatchObject({ courseId: 'cs101', conceptId: null });
    expect((await save()).body).toMatchObject({ courseId: null, conceptId: null });
    expect(await list()).toHaveLength(2);
  });

  it('does not count the same session twice', async () => {
    const [topic, other] = addCourse();
    const first = await save({ conceptId: topic });
    const again = await save({ conceptId: topic, seconds: 1501 });
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    await save({ conceptId: other });
    expect(await list()).toHaveLength(2);
  });

  it('stores the start in UTC, and uses the local day when none is sent', async () => {
    const { body } = await save({ startedAt: '2026-07-06T15:30:00+05:30', today: undefined });
    expect(body.startedAt).toBe('2026-07-06T10:00:00.000Z');
    expect(body.studiedOn).toBe(toLocalDate(new Date()));
  });

  it.each([1, 43200])('accepts %p seconds', async (seconds) => {
    expect((await save({ seconds })).status).toBe(201);
  });

  it.each([0, -5, 43201, 90.5, '1500', null, undefined])('rejects %p seconds', async (seconds) => {
    const res = await save({ seconds });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/whole number from 1 to 43200/);
    expect(await list()).toEqual([]);
  });

  it.each([undefined, null, 1783351800000, 'yesterday', '2026-07-06', '2026-02-30T10:00:00Z', '2026-07-06T25:00:00Z'])(
    'rejects %p as a start',
    async (startedAt) => {
      const res = await save({ startedAt });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/startedAt/);
    }
  );

  it('rejects an invalid day and ids that are not text', async () => {
    expect((await save({ today: '2026-02-30' })).status).toBe(400);
    expect((await save({ conceptId: 7 })).status).toBe(400);
    expect((await save({ courseId: {} })).status).toBe(400);
  });

  it('answers 404 for a topic or course that does not exist', async () => {
    addCourse();
    const topic = await save({ conceptId: 'gone', courseId: 'cs101' });
    expect([topic.status, topic.body.error]).toEqual([404, 'Topic not found.']);
    const course = await save({ courseId: 'gone' });
    expect([course.status, course.body.error]).toEqual([404, 'Course not found.']);
  });
});

describe('GET /sessions', () => {
  beforeEach(async () => {
    await save({ startedAt: '2026-07-08T09:00:00.000Z', today: '2026-07-08' });
    await save({ startedAt: '2026-07-06T09:00:00.000Z', today: '2026-07-06' });
    await save({ startedAt: '2026-07-07T09:00:00.000Z', today: '2026-07-07' });
  });

  it.each([
    ['', ['2026-07-06', '2026-07-07', '2026-07-08']],
    ['?from=2026-07-07', ['2026-07-07', '2026-07-08']],
    ['?to=2026-07-07', ['2026-07-06', '2026-07-07']],
    ['?from=2026-07-07&to=2026-07-07', ['2026-07-07']],
    ['?from=2026-08-01', []],
  ])('lists the days in %p, oldest first', async (query, days) => {
    expect((await list(query)).map((session) => session.studiedOn)).toEqual(days);
  });

  it('rejects a day that is not real', async () => {
    const res = await request(app).get('/sessions?from=2026-02-30');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^from must be a real date/);
  });
});

describe('DELETE /sessions/:id', () => {
  it('deletes one session, once', async () => {
    const { body } = await save();
    expect((await request(app).delete(`/sessions/${body.id}`)).body).toEqual({ ok: true });
    expect(await list()).toEqual([]);
    expect((await request(app).delete(`/sessions/${body.id}`)).status).toBe(404);
  });
});

describe('stored study time', () => {
  it('adds up the time of each topic', async () => {
    const [topic, other] = addCourse();
    await save({ conceptId: topic, seconds: 100 });
    await save({ conceptId: topic, seconds: 50, startedAt: '2026-07-07T10:00:00.000Z' });
    await save({ courseId: 'cs101', seconds: 999 });
    expect(secondsByConcept()).toEqual(new Map([[topic, 150]]));
    expect(secondsByConcept().has(other)).toBe(false);
  });

  it('stays when its topic is removed, and goes with its course', async () => {
    const [topic] = addCourse();
    await save({ conceptId: topic });
    getDb().prepare('DELETE FROM concepts WHERE id = ?').run(topic);
    expect(await list()).toMatchObject([{ courseId: 'cs101', conceptId: null }]);
    getDb().prepare('DELETE FROM courses WHERE id = ?').run('cs101');
    expect(await list()).toEqual([]);
  });
});
