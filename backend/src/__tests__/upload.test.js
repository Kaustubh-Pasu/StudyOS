jest.mock('../services/ai');

const request = require('supertest');
const express = require('express');
const { parseSyllabus, parseModuleSupplement } = require('../services/ai');
const { ProviderError } = require('../services/providers/errors');
const uploadRouter = require('../routes/upload');
const { createCourse, getCourse, listCourses, updateModules, deleteCourse } = require('../db/courses');
const { useTempData } = require('./helpers/tempData');
const { getDb } = require('../db');

useTempData();

const app = express();
app.use(express.json());
app.use('/upload', uploadRouter);

beforeEach(() => {
  parseSyllabus.mockReset();
  parseModuleSupplement.mockReset();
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
    expect(getCourse(res.body.courseId).modules[0].assessmentDates).toEqual([
      { type: 'quiz', date: '2026-09-01', description: 'Quiz 1' },
    ]);
  });

  it('includes flaggedModules with modules that have zero concepts', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [
        { name: 'Has Concepts', concepts: [{ name: 'C1', difficulty: 3 }], assessmentDates: [] },
        { name: 'Empty Module', concepts: [], assessmentDates: [] },
      ],
    });

    const res = await upload();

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

    const res = await upload();

    expect(res.body.flaggedModules).toEqual([]);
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

describe('PATCH /upload/confirm/:courseId', () => {
  function makeCourse() {
    return createCourse({
      id: 'bio-1',
      name: 'Biology',
      modules: [
        {
          name: 'Cells',
          concepts: [
            { name: 'Membrans', difficulty: 2 },
            { name: 'Organelles', difficulty: 4 },
          ],
        },
      ],
    });
  }

  it('returns 400 for a path-traversal id', async () => {
    const res = await request(app)
      .patch('/upload/confirm/..%2f..%2fpreferences')
      .send({ modules: [] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid course id.');
  });

  it('returns 400 when modules is not an array', async () => {
    makeCourse();
    const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('modules must be an array.');
  });

  it('returns 404 for an unknown course', async () => {
    const res = await request(app).patch('/upload/confirm/missing').send({ modules: [] });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Course not found.');
  });

  it('saves the edited modules and stamps confirmedAt', async () => {
    makeCourse();
    const edited = [{ name: 'Cell biology', concepts: [{ name: 'Membranes', difficulty: 3 }], assessmentDates: [] }];

    const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: edited });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const saved = getCourse('bio-1');
    expect(saved.modules.map((m) => m.name)).toEqual(['Cell biology']);
    expect(saved.confirmedAt).toEqual(expect.any(String));
  });

  it('returns 400 for a module without a name and leaves the course unchanged', async () => {
    makeCourse();
    const edited = [{ concepts: [{ name: 'Membranes', difficulty: 3 }], assessmentDates: [] }];

    const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: edited });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Every module needs a name.');
    expect(getCourse('bio-1').modules.map((m) => m.name)).toEqual(['Cells']);
  });

  it('returns 400 for a concept without a name and leaves the course unchanged', async () => {
    makeCourse();
    const edited = [{ name: 'Cells', concepts: [{ name: '  ', difficulty: 3 }], assessmentDates: [] }];

    const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: edited });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Every concept needs a name.');
    expect(getCourse('bio-1').modules[0].concepts.map((c) => c.name)).toEqual([
      'Membrans',
      'Organelles',
    ]);
  });

  it('hides an unexpected error behind a generic message', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    makeCourse();
    // Any write now fails inside SQLite with its own raw message.
    getDb().exec('PRAGMA query_only = ON');
    const edited = [{ name: 'Cells', concepts: [] }];

    const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: edited });

    getDb().exec('PRAGMA query_only = OFF');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to save modules.' });
    jest.restoreAllMocks();
  });

  it('stores assessment values that are not text instead of failing', async () => {
    makeCourse();
    const edited = [
      {
        name: 'Cells',
        concepts: [],
        assessmentDates: [null, { type: 'quiz', date: 20261010, description: 7 }],
      },
    ];

    const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: edited });

    expect(res.status).toBe(200);
    expect(getCourse('bio-1').modules[0].assessmentDates).toEqual([
      { type: 'quiz', date: '20261010', description: '7' },
    ]);
  });

  it('rejects a module whose concepts are not a list', async () => {
    makeCourse();
    const edited = [{ name: 'Cells', concepts: { name: 'Membranes' } }];

    const res = await request(app).patch('/upload/confirm/bio-1').send({ modules: edited });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Every module's concepts must be a list." });
    expect(getCourse('bio-1').modules[0].concepts).toHaveLength(2);
  });

  it('renaming concepts on confirm keeps their ids', async () => {
    const course = makeCourse();
    const [mod] = course.modules;
    const edited = [
      {
        ...mod,
        concepts: [
          { ...mod.concepts[0], name: 'Membranes' },
          { ...mod.concepts[1], name: 'Organelles and their jobs' },
        ],
      },
    ];

    await request(app).patch('/upload/confirm/bio-1').send({ modules: edited });

    const saved = getCourse('bio-1').modules[0];
    expect(saved.id).toBe(mod.id);
    expect(saved.concepts.map((c) => c.id)).toEqual(mod.concepts.map((c) => c.id));
    expect(saved.concepts.map((c) => c.name)).toEqual(['Membranes', 'Organelles and their jobs']);
  });
});

describe('POST /upload/supplement', () => {
  const courseId = 'supplement-test';
  const flaggedModule = 'Empty Module';

  beforeEach(() => {
    createCourse({
      id: courseId,
      name: 'Supplement Test Course',
      createdAt: '2026-01-01T00:00:00.000Z',
      modules: [
        {
          name: 'Full Module',
          concepts: [{ name: 'Existing Concept', difficulty: 3 }],
          assessmentDates: [],
        },
        { name: flaggedModule, concepts: [], assessmentDates: [] },
      ],
    });
  });

  function supplement(moduleNames) {
    return request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('moduleNames', JSON.stringify(moduleNames))
      .field('syllabusText', 'Textbook content');
  }

  it('merges supplement concepts into the flagged module and returns the updated course', async () => {
    parseModuleSupplement.mockResolvedValueOnce({
      modules: [{ name: flaggedModule, concepts: [{ name: 'New Concept', difficulty: 2 }], assessmentDates: [] }],
    });

    const res = await supplement([flaggedModule]);

    expect(res.status).toBe(200);
    expect(res.body.courseId).toBe(courseId);
    const filled = res.body.modules.find((m) => m.name === flaggedModule);
    expect(filled.concepts).toEqual([{ id: expect.any(String), name: 'New Concept', difficulty: 2 }]);
    expect(res.body.flaggedModules).toEqual([]);
  });

  it('does not overwrite a module that already has concepts', async () => {
    parseModuleSupplement.mockResolvedValueOnce({
      modules: [
        { name: 'Full Module', concepts: [{ name: 'Overwrite Attempt', difficulty: 1 }], assessmentDates: [] },
      ],
    });

    const res = await supplement(['Full Module']);

    expect(res.status).toBe(200);
    const full = res.body.modules.find((m) => m.name === 'Full Module');
    expect(full.concepts.map((c) => c.name)).toEqual(['Existing Concept']);
  });

  it('supplement fills only the empty module when two share a name', async () => {
    createCourse({
      id: 'twins',
      name: 'Twins',
      modules: [
        { name: 'Review', concepts: [{ name: 'Original', difficulty: 3 }] },
        { name: 'Review', concepts: [] },
      ],
    });
    parseModuleSupplement.mockResolvedValueOnce({
      modules: [{ name: 'Review', concepts: [{ name: 'Added', difficulty: 2 }], assessmentDates: [] }],
    });

    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', 'twins')
      .field('moduleNames', JSON.stringify(['Review']))
      .field('syllabusText', 'content');

    expect(res.status).toBe(200);
    expect(res.body.modules.map((m) => m.concepts.map((c) => c.name))).toEqual([['Original'], ['Added']]);
  });

  it('keeps edits made while the AI was answering', async () => {
    parseModuleSupplement.mockImplementationOnce(async () => {
      // The user renames the full module's concept while the AI is working.
      const current = getCourse(courseId);
      current.modules[0].concepts[0].name = 'Edited meanwhile';
      updateModules(courseId, current.modules);
      return {
        modules: [{ name: flaggedModule, concepts: [{ name: 'New Concept', difficulty: 2 }], assessmentDates: [] }],
      };
    });

    const res = await supplement([flaggedModule]);

    expect(res.status).toBe(200);
    const saved = getCourse(courseId);
    expect(saved.modules[0].concepts[0].name).toBe('Edited meanwhile');
    expect(saved.modules[1].concepts.map((c) => c.name)).toEqual(['New Concept']);
  });

  it('returns 404 when the course is deleted while the AI was answering', async () => {
    parseModuleSupplement.mockImplementationOnce(async () => {
      deleteCourse(courseId);
      return { modules: [] };
    });

    const res = await supplement([flaggedModule]);

    expect(res.status).toBe(404);
  });

  it('passes a provider error on to the user', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    parseModuleSupplement.mockRejectedValueOnce(new ProviderError('Slow down.', 429));

    const res = await supplement([flaggedModule]);

    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'Slow down.' });
    jest.restoreAllMocks();
  });

  it('hides an unexpected error behind a generic message', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    parseModuleSupplement.mockRejectedValueOnce(new Error('SQLITE_BUSY: database is locked'));

    const res = await supplement([flaggedModule]);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to process supplement.' });
    jest.restoreAllMocks();
  });

  it('returns 404 when course does not exist', async () => {
    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', 'nonexistent-course')
      .field('moduleNames', JSON.stringify([flaggedModule]))
      .field('syllabusText', 'some content');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Course not found.');
    expect(parseModuleSupplement).not.toHaveBeenCalled();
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
