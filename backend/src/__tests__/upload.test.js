const os = require('os');
const fs = require('fs');
const path = require('path');

// Set DATA_DIR before any module loads (routes use process.env.DATA_DIR at call time)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-test-'));
process.env.DATA_DIR = tmpDir;

jest.mock('../services/ai');

const request = require('supertest');
const { ProviderError } = require('../services/providers/errors');
const express = require('express');
const { parseSyllabus, parseModuleSupplement } = require('../services/ai');
const uploadRouter = require('../routes/upload');

const app = express();
app.use(express.json());
app.use('/upload', uploadRouter);

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

describe('POST /upload — flagging', () => {
  it('includes flaggedModules with modules that have zero concepts', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [
        { name: 'Has Concepts', concepts: [{ name: 'C1', difficulty: 3 }], assessmentDates: [] },
        { name: 'Empty Module', concepts: [], assessmentDates: [] },
      ],
    });

    const res = await request(app)
      .post('/upload')
      .field('courseName', 'Test Course')
      .field('syllabusText', 'some syllabus content');

    expect(res.status).toBe(200);
    expect(res.body.flaggedModules).toEqual(['Empty Module']);
  });

  it('returns empty flaggedModules when all modules have concepts', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [
        { name: 'Module A', concepts: [{ name: 'C1', difficulty: 2 }], assessmentDates: [] },
        { name: 'Module B', concepts: [{ name: 'C2', difficulty: 4 }], assessmentDates: [] },
      ],
    });

    const res = await request(app)
      .post('/upload')
      .field('courseName', 'Another Course')
      .field('syllabusText', 'some syllabus content');

    expect(res.status).toBe(200);
    expect(res.body.flaggedModules).toEqual([]);
  });
});

describe('PATCH /upload/confirm/:courseId', () => {
  it('returns 400 for a path-traversal id instead of touching a file outside coursesDir()', async () => {
    const res = await request(app)
      .patch('/upload/confirm/..%2f..%2fpreferences')
      .send({ modules: [] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid course id.');
  });
});

describe('POST /upload/supplement', () => {
  const courseId = 'supplement-test';
  const flaggedModule = 'Empty Module';

  beforeEach(() => {
    const dir = path.join(tmpDir, 'courses');
    fs.mkdirSync(dir, { recursive: true });
    const courseData = {
      id: courseId,
      name: 'Supplement Test Course',
      createdAt: '2026-01-01T00:00:00.000Z',
      modules: [
        {
          name: 'Full Module',
          concepts: [{ name: 'Existing Concept', difficulty: 3 }],
          assessmentDates: [],
        },
        {
          name: flaggedModule,
          concepts: [],
          assessmentDates: [],
        },
      ],
    };
    fs.writeFileSync(
      path.join(dir, `${courseId}.json`),
      JSON.stringify(courseData, null, 2)
    );
  });

  it('merges supplement concepts into the flagged module and returns updated course', async () => {
    parseModuleSupplement.mockResolvedValueOnce({
      modules: [
        {
          name: flaggedModule,
          concepts: [{ name: 'New Concept', difficulty: 2 }],
          assessmentDates: [],
        },
      ],
    });

    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('moduleNames', JSON.stringify([flaggedModule]))
      .field('syllabusText', 'Textbook content about the empty module');

    expect(res.status).toBe(200);
    const supplemented = res.body.modules.find((m) => m.name === flaggedModule);
    expect(supplemented.concepts).toEqual([{ name: 'New Concept', difficulty: 2 }]);
    expect(res.body.flaggedModules).toEqual([]);
  });

  it('does not overwrite a module that already has concepts', async () => {
    parseModuleSupplement.mockResolvedValueOnce({
      modules: [
        {
          name: 'Full Module',
          concepts: [{ name: 'Overwrite Attempt', difficulty: 1 }],
          assessmentDates: [],
        },
      ],
    });

    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('moduleNames', JSON.stringify(['Full Module']))
      .field('syllabusText', 'some content');

    expect(res.status).toBe(200);
    const fullMod = res.body.modules.find((m) => m.name === 'Full Module');
    expect(fullMod.concepts[0].name).toBe('Existing Concept');
  });

  it('returns 404 when course does not exist', async () => {
    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', 'nonexistent-course')
      .field('moduleNames', JSON.stringify([flaggedModule]))
      .field('syllabusText', 'some content');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Course not found.');
  });

  it('returns 400 when no content is provided', async () => {
    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('moduleNames', JSON.stringify([flaggedModule]));

    expect(res.status).toBe(400);
  });

  it('returns 400 when moduleNames is missing', async () => {
    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('syllabusText', 'some content');

    expect(res.status).toBe(400);
  });
});

describe('POST /upload — AI failures', () => {
  it('passes a provider error on to the user', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    parseSyllabus.mockRejectedValueOnce(new ProviderError('Slow down.', 429));
    const res = await request(app).post('/upload').field('syllabusText', 'text');
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'Slow down.' });
    jest.restoreAllMocks();
  });
});
