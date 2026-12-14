const request = require('./helpers/request');
const express = require('express');
const dataRouter = require('../routes/data');
const { createCourse, listCourses } = require('../db/courses');
const { savePreferences } = require('../db/preferences');
const { getDb } = require('../db');
const { useTempData } = require('./helpers/tempData');

useTempData();

// As in index.js: the data routes come before the app-wide parser.
const app = express();
app.use('/data', dataRouter);
app.use(express.json());

const TODAY = '2026-12-14';

beforeEach(() => {
  createCourse({
    id: 'cs',
    name: 'CS 101',
    modules: [{ name: 'M', concepts: [{ name: 'Arrays', difficulty: 2 }] }],
  });
  savePreferences({ availableDays: ['Monday'], dailyHours: 2 });
});

async function exportFile() {
  return (await request(app).get('/data/export')).body;
}

it('GET /data describes what is stored', async () => {
  const res = await request(app).get('/data');
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({
    inDocker: false,
    counts: { courses: 1, concepts: 1, finished: 0 },
    files: [{ name: 'studyos.db' }],
  });
});

it('GET /data/export returns the export file', async () => {
  const file = await exportFile();
  expect(file).toMatchObject({ app: 'studyos', formatVersion: 1, courses: [{ id: 'cs' }] });
  expect(Number.isNaN(Date.parse(file.exportedAt))).toBe(false);
});

it('tells the browser not to keep a copy, so none outlives a delete', async () => {
  const res = await request(app).get('/data/export');
  expect(res.headers['cache-control']).toBe('no-store');
});

it('POST /data/import/preview summarises the file', async () => {
  const res = await request(app).post('/data/import/preview').send({ file: await exportFile() });
  expect(res.status).toBe(200);
  expect(res.body.courses).toEqual([
    { id: 'cs', name: 'CS 101', conceptCount: 1, finishedCount: 0, status: 'already_here' },
  ]);
});

it('POST /data/import adds a chosen course and plans it', async () => {
  const file = await exportFile();
  file.courses[0].id = 'cs-2';
  const res = await request(app)
    .post('/data/import')
    .send({ mode: 'add', file, courseIds: ['cs-2'], includeFinished: false, today: TODAY });
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ courseCount: 1, planned: true });
});

it('DELETE /data removes everything', async () => {
  const res = await request(app).delete('/data');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true });
  expect(listCourses()).toEqual([]);
});

describe('refusals', () => {
  afterEach(() => expect(listCourses()).toHaveLength(1)); // nothing was changed

  it.each(['/data/import', '/data/import/preview'])('%s answers 400 for a file that is not an export', async (path) => {
    const res = await request(app).post(path).send({ mode: 'replace', file: { hello: 1 } });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "This isn't a StudyOS export." });
  });

  it('answers 400 for a date that does not exist', async () => {
    const file = await exportFile();
    const res = await request(app)
      .post('/data/import')
      .send({ mode: 'add', file, courseIds: ['cs'], today: '2026-02-30' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('today');
  });

  it('answers 400 for broken JSON', async () => {
    const res = await request(app)
      .post('/data/import')
      .set('Content-Type', 'application/json')
      .send('{ broken');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "This isn't a StudyOS export." });
  });

  it('answers 413 for more than 10 MB', async () => {
    const res = await request(app)
      .post('/data/import')
      .send({ mode: 'replace', file: 'x'.repeat(10 * 1024 * 1024) });
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'This file is too big. The limit is 10 MB.' });
  });

  // Another website can send text/plain without asking the browser first.
  it('ignores a body that is not sent as JSON', async () => {
    const body = JSON.stringify({ mode: 'replace', file: { ...(await exportFile()), courses: [] } });
    const res = await request(app).post('/data/import').set('Content-Type', 'text/plain').send(body);
    expect(res.status).toBe(400);
  });
});

it('hides the cause of an unexpected failure', async () => {
  const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
  getDb().exec('DROP TABLE completions');
  const res = await request(app).get('/data/export');
  expect(res.status).toBe(500);
  expect(res.body).toEqual({ error: 'Failed to export your data.' });
  logged.mockRestore();
});
