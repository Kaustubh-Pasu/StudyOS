jest.mock('../services/ai');

const request = require('./helpers/request');
const express = require('express');
const coursesRouter = require('../routes/courses');
const { createCourse, getCourse, deleteCourse } = require('../db/courses');
const { getPreferences, savePreferences } = require('../db/preferences');
const { getPlan, getSchedule, completeConcept } = require('../db/plan');
const { rebuildPlan } = require('../services/planner');
const { parseAdditionalFile } = require('../services/ai');
const { ProviderError } = require('../services/providers/errors');
const { getDb } = require('../db');
const { useTempData } = require('./helpers/tempData');

useTempData();

// Mounted before any JSON parser, as in index.js.
const app = express();
app.use('/courses', coursesRouter);

const TODAY = '2026-07-06'; // a Monday
const ALL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const COURSE_A = {
  id: 'cs101',
  name: 'CS 101',
  createdAt: '2026-01-01T00:00:00.000Z',
  confirmedAt: '2026-01-02T00:00:00.000Z',
  modules: [
    {
      name: 'Arrays',
      concepts: [
        { name: 'Dynamic arrays', difficulty: 2 },
        { name: 'Sorting', difficulty: 3 },
      ],
      assessmentDates: [{ type: 'exam', date: '2099-12-01', description: 'Midterm' }],
    },
    {
      name: 'Trees',
      concepts: [{ name: 'Binary search tree', difficulty: 4 }],
      assessmentDates: [],
    },
  ],
};

const COURSE_B = {
  id: 'engl101',
  name: 'English 101',
  createdAt: '2026-01-03T00:00:00.000Z',
  modules: [
    {
      name: 'Essays',
      concepts: [{ name: 'Thesis statements', difficulty: 2 }],
      assessmentDates: [
        { type: 'quiz', date: '2099-11-01', description: '' },
        { type: 'quiz', date: '2099-11-15', description: '' },
      ],
    },
  ],
};

function setPrefs(courseModes = {}) {
  savePreferences({ availableDays: ALL_DAYS, dailyHours: 3, courseModes });
}

// ── GET /courses ─────────────────────────────────────────────────────────────

describe('GET /courses', () => {
  it('returns [] when there are no courses', async () => {
    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns a summary with correct counts for a single course', async () => {
    createCourse(COURSE_A);

    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);

    const summary = res.body[0];
    expect(summary.id).toBe('cs101');
    expect(summary.name).toBe('CS 101');
    expect(summary.moduleCount).toBe(2);
    expect(summary.conceptCount).toBe(3); // 2 in Arrays + 1 in Trees
    expect(summary.assessmentCount).toBe(1); // 1 in Arrays + 0 in Trees
    expect(summary.createdAt).toBe(COURSE_A.createdAt);
    expect(summary.confirmedAt).toBe(COURSE_A.confirmedAt);
  });

  it('counts an assessment once, however many modules it covers', async () => {
    const final = { type: 'final', date: '2099-12-10', description: '' };
    const quiz = { type: 'quiz', date: null, description: '' };
    createCourse({
      ...COURSE_A,
      modules: [
        { name: 'Arrays', concepts: [], assessmentDates: [final, quiz, quiz] },
        { name: 'Trees', concepts: [], assessmentDates: [final] },
      ],
    });

    const res = await request(app).get('/courses');

    expect(res.body[0].assessmentCount).toBe(3); // the final and two separate quizzes
    expect(res.body[0].assessments).toEqual([final, quiz, quiz]);
  });

  it('returns one summary per course', async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B);

    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);
    expect(res.body.map((c) => c.id)).toEqual(['cs101', 'engl101']);

    const engl = res.body.find((c) => c.id === 'engl101');
    expect(engl.moduleCount).toBe(1);
    expect(engl.conceptCount).toBe(1);
    expect(engl.assessmentCount).toBe(2);
  });

  it("includes nextAssessment: the soonest assessment on or after today across a course's modules", async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B);

    const res = await request(app).get('/courses').query({ today: TODAY });
    expect(res.status).toBe(200);

    const cs101 = res.body.find((c) => c.id === 'cs101');
    expect(cs101.nextAssessment).toEqual({ type: 'exam', date: '2099-12-01', description: 'Midterm' });

    // engl101 has two future quizzes — the earlier one wins.
    const engl101 = res.body.find((c) => c.id === 'engl101');
    expect(engl101.nextAssessment).toEqual({ type: 'quiz', date: '2099-11-01', description: '' });
  });

  it('measures nextAssessment from the date the browser sends', async () => {
    createCourse(COURSE_B);

    const early = await request(app).get('/courses').query({ today: '2099-11-01' });
    expect(early.body[0].nextAssessment.date).toBe('2099-11-01');

    const later = await request(app).get('/courses').query({ today: '2099-11-02' });
    expect(later.body[0].nextAssessment.date).toBe('2099-11-15');

    const past = await request(app).get('/courses').query({ today: '2099-11-16' });
    expect(past.body[0].nextAssessment).toBeNull();
  });

  it('returns null nextAssessment for a course with no upcoming dated assessments', async () => {
    createCourse({
      id: 'hist200',
      name: 'History 200',
      createdAt: '2026-01-01T00:00:00.000Z',
      modules: [
        {
          name: 'Ancient history',
          concepts: [{ name: 'Rome', difficulty: 2 }],
          assessmentDates: [{ type: 'quiz', date: '2020-01-01', description: 'long past' }],
        },
        { name: 'Medieval history', concepts: [{ name: 'Feudalism', difficulty: 3 }], assessmentDates: [] },
      ],
    });

    const res = await request(app).get('/courses').query({ today: TODAY });
    expect(res.status).toBe(200);
    expect(res.body[0].nextAssessment).toBeNull();
  });

  it('rejects a malformed date with 400', async () => {
    const res = await request(app).get('/courses').query({ today: '2026-02-30' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/today/);
  });

  it('skips assessment dates that are not real when choosing the next one', async () => {
    const withDates = (id, dates) =>
      createCourse({
        ...COURSE_A,
        id,
        modules: [{ name: 'M', concepts: [], assessmentDates: dates.map((date) => ({ type: 'exam', date })) }],
      });
    withDates('a-mixed', ['TBD', '2027-02-30', '2027-03-05']);
    withDates('b-unreal', ['TBD', '2027-02-30']);

    const res = await request(app).get('/courses').query({ today: TODAY });

    expect(res.body[0].nextAssessment.date).toBe('2027-03-05');
    expect(res.body[1].nextAssessment).toBeNull();
  });
});

// ── GET /courses/:id ─────────────────────────────────────────────────────────

describe('GET /courses/:id', () => {
  it('returns the full course, including ids and modules', async () => {
    createCourse(COURSE_A);
    savePreferences({ availableDays: ALL_DAYS, dailyHours: 2, courseModes: { cs101: 'ahead' } });

    const res = await request(app).get('/courses/cs101');
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('cs101');
    expect(res.body.name).toBe('CS 101');
    expect(res.body.mode).toBe('ahead');
    expect(res.body.modules).toHaveLength(2);
    expect(res.body.modules[0].name).toBe('Arrays');
    expect(res.body.modules[0].concepts).toHaveLength(2);
    expect(res.body.modules[0].concepts[0].id).toEqual(expect.any(String));
  });

  it('returns 404 when the course does not exist', async () => {
    const res = await request(app).get('/courses/nonexistent');
    expect(res.status).toBe(404);
  });

  it('returns 400 for a path-traversal id using an encoded slash', async () => {
    const res = await request(app).get('/courses/..%2Ffoo');
    expect(res.status).toBe(400);
  });

  it('returns 400 for an id containing ".." even though every character is individually allowed', async () => {
    // "...." survives URL dot-segment normalization, so it reaches the handler.
    const res = await request(app).get('/courses/....');
    expect(res.status).toBe(400);
  });
});

// ── DELETE /courses/:id ──────────────────────────────────────────────────────

describe('DELETE /courses/:id', () => {
  it('deletes the course and returns ok', async () => {
    createCourse(COURSE_A);

    const res = await request(app).delete('/courses/cs101');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(getCourse('cs101')).toBeNull();
  });

  it('returns 404 when the course does not exist', async () => {
    const res = await request(app).delete('/courses/nonexistent');
    expect(res.status).toBe(404);
  });

  it('returns 400 for a path-traversal id using an encoded slash', async () => {
    const res = await request(app).delete('/courses/..%2Ffoo');
    expect(res.status).toBe(400);
  });

  it('returns 400 for an id containing ".."', async () => {
    const res = await request(app).delete('/courses/....');
    expect(res.status).toBe(400);
  });

  it('rejects a malformed date with 400 and deletes nothing', async () => {
    createCourse(COURSE_A);

    const res = await request(app).delete('/courses/cs101').query({ today: 'soon' });
    expect(res.status).toBe(400);
    expect(getCourse('cs101')).not.toBeNull();
  });

  it('deletes a course even when no plan can be built', async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B); // no preferences exist, so the rest cannot be replanned

    const res = await request(app).delete('/courses/cs101').query({ today: TODAY });

    expect(res.status).toBe(200);
    expect(getCourse('cs101')).toBeNull();
    expect(getCourse('engl101')).not.toBeNull();
    expect(getPreferences()).toBeNull();
  });

  it('deletes a course even when preferences have no study day', async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B);
    savePreferences({ availableDays: [], dailyHours: 2, courseModes: {} });

    const res = await request(app).delete('/courses/cs101').query({ today: TODAY });

    expect(res.status).toBe(200);
    expect(getCourse('cs101')).toBeNull();
  });

  it('drops the deleted course from the course modes', async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B);
    setPrefs({ cs101: 'on-pace', engl101: 'ahead' });

    await request(app).delete('/courses/cs101').query({ today: TODAY });

    expect(getPreferences().courseModes).toEqual({ engl101: 'ahead' });
  });

  it('deletes a course and replans the rest', async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B);
    setPrefs({ cs101: 'on-pace', engl101: 'on-pace' });
    rebuildPlan(TODAY);
    expect(getPlan()).toHaveLength(4);

    const res = await request(app).delete('/courses/cs101').query({ today: TODAY });

    expect(res.status).toBe(200);
    const tasks = Object.values(getSchedule()).flat();
    expect(tasks.map((t) => t.conceptName)).toEqual(['Thesis statements']);
    expect(tasks[0].courseId).toBe('engl101');
  });

  it("keeps the remaining course's finished work when it replans", async () => {
    const english = createCourse(COURSE_B);
    createCourse(COURSE_A);
    setPrefs();
    rebuildPlan(TODAY);
    completeConcept(english.modules[0].concepts[0].id, TODAY);

    await request(app).delete('/courses/cs101').query({ today: TODAY });

    const tasks = Object.values(getSchedule()).flat();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ courseId: 'engl101', completed: true });
  });

  it('leaves no schedule when the last course is removed', async () => {
    createCourse(COURSE_A);
    setPrefs();
    rebuildPlan(TODAY);

    const res = await request(app).delete('/courses/cs101').query({ today: TODAY });

    expect(res.status).toBe(200);
    expect(getSchedule()).toBeNull();
  });
});

// ── PUT /courses/:id/outline ─────────────────────────────────────────────────

describe('PUT /courses/:id/outline', () => {
  const load = async () => (await request(app).get('/courses/cs101')).body;
  const put = (body, id = 'cs101') => request(app).put(`/courses/${id}/outline`).send(body);

  async function makeBody() {
    const { version, name, modules, dates } = await load();
    return {
      version,
      today: TODAY,
      name,
      modules: modules.map(({ id, name: moduleName, concepts }) => ({ id, name: moduleName, concepts })),
      dates,
      removedConcepts: [],
      removedDates: [],
    };
  }

  it('saves the outline, updates the plan and returns what GET then returns', async () => {
    createCourse(COURSE_A);
    setPrefs();
    const body = await makeBody();
    body.modules[0].concepts.push({ key: 'new-1', name: 'Hashing', difficulty: 1 });
    body.dates[0].date = '2099-12-02';

    const res = await put(body);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      course: await load(),
      plan: 'updated',
      warnings: { assessments: [], fix: null },
    });
    expect(res.body.course.modules[0].concepts[2].name).toBe('Hashing');
    expect(res.body.course.dates[0].date).toBe('2099-12-02');
    expect(getPlan()).toHaveLength(4);
  });

  it('refuses a save that leaves out a topic, and changes nothing', async () => {
    createCourse(COURSE_A);
    const before = getCourse('cs101');
    const res = await put({ ...(await makeBody()), modules: [], dates: [], removedDates: ['D1'] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('"Dynamic arrays" is missing from this save. Nothing was changed.');
    expect(getCourse('cs101')).toEqual(before);
  });

  it('answers 409 for an old version', async () => {
    createCourse(COURSE_A);
    const body = await makeBody();
    await put({ ...body, name: 'Renamed' });
    const res = await put({ ...body, name: 'Old tab' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/changed somewhere else/);
    expect(getCourse('cs101').name).toBe('Renamed');
  });

  it('answers 404 for a course that does not exist', async () => {
    const res = await put({ version: 'x', today: TODAY }, 'missing');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Course not found.' });
  });

  it('answers 400 for an unsafe id, a bad date and a body that is not JSON', async () => {
    createCourse(COURSE_A);
    expect((await put({}, '..%2f..%2fpreferences')).body).toEqual({ error: 'Invalid course id.' });

    const badToday = await put({ ...(await makeBody()), today: '2026-02-30' });
    expect(badToday.status).toBe(400);
    expect(badToday.body.error).toMatch(/today/);

    const malformed = await request(app)
      .put('/courses/cs101/outline')
      .set('Content-Type', 'application/json')
      .send('{ nope');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({ error: 'Could not read this request.' });
  });

  it('answers 400 when the body is not sent as JSON', async () => {
    createCourse(COURSE_A);
    const res = await request(app).put('/courses/cs101/outline').type('text/plain').send('hello');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Could not read this request.' });
  });

  it('hides an unexpected error behind a generic message', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    createCourse(COURSE_A);
    const body = await makeBody();
    getDb().exec('PRAGMA query_only = ON'); // every write now fails inside SQLite

    const res = await put(body);

    getDb().exec('PRAGMA query_only = OFF');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to save this course. Nothing was changed.' });
    jest.restoreAllMocks();
  });
});

// ── POST /courses/:id/files/preview ──────────────────────────────────────────

describe('POST /courses/:id/files/preview', () => {
  const ANSWER = {
    topics: [
      { match: 'T2', module: 'M1', name: 'Ordering algorithms', difficulty: 3 },
      { match: null, module: 'M1', name: 'Hashing', difficulty: 4 },
      { match: null, module: 'N1', name: 'Breadth-first search', difficulty: 4 },
    ],
    newModules: [{ label: 'N1', name: 'Graphs' }],
    dates: [{ match: 'D1', type: 'exam', date: '2099-12-08', description: 'Midterm', modules: ['M1'] }],
  };

  beforeEach(() => parseAdditionalFile.mockReset());
  afterEach(() => jest.restoreAllMocks());

  // What the editor sends for the stored course.
  function outlineOf(course) {
    return {
      modules: course.modules.map(({ id, name, concepts }) => ({
        key: id, name, concepts: concepts.map((c) => ({ key: c.id, name: c.name })),
      })),
      dates: [{ key: 'D1', type: 'exam', date: '2099-12-01', description: 'Midterm', modules: [course.modules[0].id] }],
    };
  }

  const preview = (outline, id = 'cs101') =>
    request(app)
      .post(`/courses/${id}/files/preview`)
      .field('outline', JSON.stringify(outline))
      .field('syllabusText', 'Week 5: hashing');

  const everyTable = () =>
    getDb()
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map(({ name }) => [name, getDb().prepare(`SELECT * FROM ${name}`).all()]);

  function makePlannedCourse() {
    const course = createCourse(COURSE_A);
    setPrefs();
    rebuildPlan(TODAY);
    completeConcept(course.modules[0].concepts[0].id, TODAY);
    return course;
  }

  it('returns suggestions and stores nothing', async () => {
    const course = makePlannedCourse();
    const [arrays] = course.modules;
    const before = everyTable();
    parseAdditionalFile.mockResolvedValueOnce(ANSWER);

    const res = await preview(outlineOf(course));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      fileNames: ['Pasted text'],
      fromImages: false,
      unreadableImages: [],
      matched: [{ name: 'Ordering algorithms', concept: arrays.concepts[1].id }],
      modules: [{ key: 'add-1', name: 'Graphs' }],
      concepts: [
        { module: arrays.id, name: 'Hashing', difficulty: 4, alsoIn: null },
        { module: 'add-1', name: 'Breadth-first search', difficulty: 4, alsoIn: null },
      ],
      dates: [
        { kind: 'conflict', key: 'D1', date: '2099-12-08', type: 'exam', description: 'Midterm', typeDiffers: false },
      ],
      matchedDates: [],
    });
    expect(everyTable()).toEqual(before);
    const [outlineText, document] = parseAdditionalFile.mock.calls[0];
    expect(outlineText).toContain('T2 Sorting');
    expect(document.text).toBe('Week 5: hashing');
  });

  it('describes the unsaved draft, not the stored course', async () => {
    const outline = outlineOf(createCourse(COURSE_A));
    outline.modules.push({ key: 'new-1', name: 'Typed just now', concepts: [] });
    parseAdditionalFile.mockResolvedValueOnce({
      topics: [{ match: null, module: 'M3', name: 'Hashing', difficulty: 4 }], newModules: [], dates: [],
    });

    const res = await preview(outline);

    expect(parseAdditionalFile.mock.calls[0][0]).toContain('M3 Typed just now');
    expect(res.body.concepts[0].module).toBe('new-1');
  });

  it('can be saved: the topic gets a day and the file is listed', async () => {
    const course = makePlannedCourse();
    parseAdditionalFile.mockResolvedValueOnce(ANSWER);
    const { body: suggestions } = await preview(outlineOf(course));

    const { body: stored } = await request(app).get('/courses/cs101');
    const [{ name, difficulty }] = suggestions.concepts;
    stored.modules[0].concepts.push({ key: 'new-1', name, difficulty });
    const res = await request(app).put('/courses/cs101/outline').send({
      version: stored.version,
      today: TODAY,
      name: stored.name,
      modules: stored.modules.map(({ id, name: moduleName, concepts }) => ({ id, name: moduleName, concepts })),
      dates: stored.dates,
      removedConcepts: [],
      removedDates: [],
      newFiles: suggestions.fileNames,
    });

    expect(res.status).toBe(200);
    expect(res.body.course.files.map((file) => file.name)).toEqual(['Pasted text']);
    const added = res.body.course.modules[0].concepts.find((concept) => concept.name === 'Hashing');
    expect(getPlan().map((entry) => entry.conceptId)).toContain(added.id);
    expect(res.body.course.finishedIds).toEqual([course.modules[0].concepts[0].id]);
  });

  it('does not bring back a course deleted while the AI was answering', async () => {
    const course = createCourse(COURSE_A);
    parseAdditionalFile.mockImplementationOnce(async () => {
      deleteCourse('cs101');
      return ANSWER;
    });
    await preview(outlineOf(course));
    expect(getCourse('cs101')).toBeNull();
  });

  it('refuses a problem with the request before asking the AI', async () => {
    const outline = outlineOf(createCourse(COURSE_A));

    const missing = await preview(outline, 'missing');
    expect([missing.status, missing.body]).toEqual([404, { error: 'Course not found.' }]);

    const unsafe = await preview(outline, '..%2f..%2fpreferences');
    expect([unsafe.status, unsafe.body]).toEqual([400, { error: 'Invalid course id.' }]);

    const badOutline = await preview({ modules: 'x' });
    expect([badOutline.status, badOutline.body]).toEqual([400, { error: 'Could not read this request.' }]);

    const nothing = await request(app)
      .post('/courses/cs101/files/preview')
      .field('outline', JSON.stringify(outline));
    expect([nothing.status, nothing.body]).toEqual([400, { error: 'Choose a PDF, add photos, or paste some text.' }]);

    const notAForm = await request(app).post('/courses/cs101/files/preview').send({ outline });
    expect([notAForm.status, notAForm.body]).toEqual([400, { error: 'Could not read this request.' }]);

    expect(parseAdditionalFile).not.toHaveBeenCalled();
  });

  it.each([
    ['passes on a provider error', new ProviderError('Slow down.', 429), 429, 'Slow down.'],
    ['hides an unexpected one', new Error('secret detail'), 500, 'Failed to read this file. Nothing was changed.'],
  ])('%s and changes nothing', async (_what, failure, status, error) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const course = makePlannedCourse();
    const before = everyTable();
    parseAdditionalFile.mockRejectedValueOnce(failure);

    const res = await preview(outlineOf(course));

    expect([res.status, res.body]).toEqual([status, { error }]);
    expect(everyTable()).toEqual(before);
  });
});
