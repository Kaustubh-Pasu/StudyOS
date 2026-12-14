jest.mock('../services/ai');

const request = require('./helpers/request');
const express = require('express');
const { parseSyllabus } = require('../services/ai');
const { ProviderError } = require('../services/providers/errors');
const uploadRouter = require('../routes/upload');
const { getCourse, listCourses } = require('../db/courses');
const { useTempData } = require('./helpers/tempData');
const { jpeg } = require('./helpers/images');

useTempData();

const app = express();
app.use(express.json());
app.use('/upload', uploadRouter);

beforeEach(() => {
  parseSyllabus.mockReset();
});

function upload() {
  return request(app)
    .post('/upload')
    .field('courseName', 'Test Course')
    .field('syllabusText', 'some syllabus content');
}

describe('POST /upload', () => {
  it('saves the course and returns it with its ids', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [
        {
          name: 'Intro',
          concepts: [{ name: 'C1', difficulty: 3 }],
          assessmentDates: [{ type: 'quiz', date: '2026-09-01', description: 'Quiz 1' }],
        },
      ],
    });

    const res = await upload();

    expect(res.status).toBe(200);
    expect(res.body.courseId).toMatch(/^test-course-/);
    expect(res.body.id).toBe(res.body.courseId);
    expect(res.body.name).toBe('Test Course');
    expect(res.body.modules[0].concepts[0]).toMatchObject({ id: expect.any(String), name: 'C1' });
    expect(res.body.version).toMatch(/^[0-9a-f]{64}$/);
    expect(res.body.dates).toEqual([
      {
        id: 'D1',
        type: 'quiz',
        date: '2026-09-01',
        description: 'Quiz 1',
        modules: [res.body.modules[0].id],
      },
    ]);
    expect(res.body.finishedIds).toEqual([]);
    expect(getCourse(res.body.courseId).modules[0].assessmentDates).toEqual([
      { type: 'quiz', date: '2026-09-01', description: 'Quiz 1' },
    ]);
  });

  it('stores assessment values that are not text instead of failing', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [
        { name: 'M', concepts: [], assessmentDates: [null, { type: 'quiz', date: 20261010, description: 7 }] },
      ],
    });

    const res = await upload();

    expect(res.status).toBe(200);
    expect(res.body.modules[0].assessmentDates).toEqual([
      { type: 'quiz', date: '20261010', description: '7' },
    ]);
  });

  it('stores and returns the name of the file', async () => {
    parseSyllabus.mockResolvedValueOnce({ modules: [] });

    const res = await upload();

    expect(res.body.files).toEqual([{ name: 'Pasted text', addedAt: res.body.createdAt }]);
    expect(getCourse(res.body.id).files).toEqual(res.body.files);
  });

  it('reads photos and says which could not be read, storing only the names of the others', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [{ name: 'Intro', concepts: [], assessmentDates: [] }],
      unreadableImages: ['IMG_2.heic'],
    });

    const res = await request(app)
      .post('/upload')
      .field('courseName', 'Photos')
      .attach('images', jpeg(40, 30), 'IMG_1.heic')
      .attach('images', jpeg(40, 30), 'IMG_2.heic');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ fromImages: true, unreadableImages: ['IMG_2.heic'] });
    expect(parseSyllabus.mock.calls[0][0].images).toHaveLength(2);
    const stored = getCourse(res.body.id);
    expect(stored.files.map((f) => f.name)).toEqual(['IMG_1.heic']);
    expect(JSON.stringify(stored)).not.toContain(jpeg(40, 30).toString('base64'));
  });

  it('keeps a module without topics, for the editor to point out', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [{ name: 'Empty Module', concepts: [], assessmentDates: [] }],
    });

    const res = await upload();

    expect(res.body.modules).toEqual([expect.objectContaining({ name: 'Empty Module', concepts: [] })]);
    expect(res.body).not.toHaveProperty('flaggedModules');
  });

  it('creates no course from a file that is not a PDF', async () => {
    const res = await request(app).post('/upload').attach('syllabus', Buffer.from('PK'), 'notes.pdf');
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("This PDF couldn't be read.");
    expect(parseSyllabus).not.toHaveBeenCalled();
    expect(listCourses()).toEqual([]);
  });

  it('returns 400 when there is nothing to parse', async () => {
    const res = await request(app).post('/upload').field('courseName', 'X');
    expect(res.status).toBe(400);
    expect(parseSyllabus).not.toHaveBeenCalled();
    expect(listCourses()).toEqual([]);
  });

  it('passes a provider error on to the user', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    parseSyllabus.mockRejectedValueOnce(new ProviderError('Slow down.', 429));

    const res = await upload();

    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'Slow down.' });
    expect(listCourses()).toEqual([]);
    jest.restoreAllMocks();
  });

  it('hides an unexpected error behind a generic message', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    parseSyllabus.mockRejectedValueOnce(new Error('NOT NULL constraint failed: modules.name'));

    const res = await upload();

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to process syllabus.' });
    jest.restoreAllMocks();
  });
});

it('no longer has the confirm route, which could delete topics without saying so', async () => {
  const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: [] });
  expect(res.status).toBe(404);
});

it('no longer has the supplement route', async () => {
  const res = await request(app).post('/upload/supplement').field('syllabusText', 'Sorting');
  expect(res.status).toBe(404);
});
