const request = require('supertest');
const express = require('express');
const coursesRouter = require('../routes/courses');
const { createCourse, getCourse } = require('../db/courses');
const { getPreferences, savePreferences } = require('../db/preferences');
const { getPlan, getSchedule, completeConcept } = require('../db/plan');
const { rebuildPlan } = require('../services/planner');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use(express.json());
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
