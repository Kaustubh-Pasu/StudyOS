const request = require('supertest');
const express = require('express');
const scheduleRouter = require('../routes/schedule');
const { createCourse } = require('../db/courses');
const { savePreferences } = require('../db/preferences');
const { getPlan, getFinished, getSchedule } = require('../db/plan');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use(express.json());
app.use('/schedule', scheduleRouter);

const TODAY = '2026-07-06'; // a Monday
const ALL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function addCourse(overrides = {}) {
  return createCourse({
    id: 'cs101',
    name: 'Data Structures',
    modules: [
      {
        name: 'Arrays',
        concepts: [
          { name: 'Dynamic arrays', difficulty: 2 },
          { name: 'Sorting', difficulty: 3 },
        ],
        assessmentDates: [],
      },
    ],
    ...overrides,
  });
}

function setPrefs(overrides = {}) {
  savePreferences({ availableDays: ALL_DAYS, dailyHours: 2, courseModes: {}, ...overrides });
}

async function plannedTask() {
  addCourse();
  setPrefs();
  await generate();
  const [task] = Object.values(getSchedule()).flat();
  return task;
}

function generate(today = TODAY) {
  return request(app).post('/schedule/generate').send({ today });
}

function datesOf(schedule) {
  return Object.keys(schedule).sort();
}

describe('GET /schedule', () => {
  it('returns 404 when there is no plan', async () => {
    const res = await request(app).get('/schedule');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('No schedule found. Generate one first.');
  });

  it('returns the tasks by date', async () => {
    addCourse();
    setPrefs();
    await generate();

    const res = await request(app).get('/schedule');

    expect(res.status).toBe(200);
    const tasks = Object.values(res.body).flat();
    expect(tasks.map((t) => t.conceptName).sort()).toEqual(['Dynamic arrays', 'Sorting']);
    expect(tasks[0]).toMatchObject({ courseId: 'cs101', courseName: 'Data Structures', completed: false });
  });
});

describe('POST /schedule/generate', () => {
  it('returns 400 when no preferences exist', async () => {
    addCourse();
    const res = await generate();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No preferences found. Complete setup first.');
  });

  it('returns 400 when no courses exist', async () => {
    setPrefs();
    const res = await generate();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No courses found. Upload a syllabus first.');
  });

  it('returns 400 when no study day is chosen', async () => {
    addCourse();
    setPrefs({ availableDays: [] });
    const res = await generate();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Choose at least one study day.');
  });

  it('saves the plan and returns counts and warnings', async () => {
    addCourse();
    setPrefs();

    const res = await generate();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      taskCount: 2,
      daysCount: 2, // 60 + 90 minutes do not fit in a 2-hour day
      warnings: { assessments: [], fix: null },
    });
    expect(getPlan()).toHaveLength(2);
  });

  it('starts on the date the browser sends', async () => {
    addCourse();
    setPrefs();

    await generate('2031-03-03'); // a Monday far from the real date

    expect(datesOf(getSchedule())[0]).toBe('2031-03-03');
  });

  it('uses the server date when the browser sends none', async () => {
    addCourse();
    setPrefs();

    const res = await request(app).post('/schedule/generate');

    expect(res.status).toBe(200);
    expect(res.body.taskCount).toBe(2);
  });

  it('rejects today=2026-02-30 with 400 without changing the plan', async () => {
    addCourse();
    setPrefs();
    await generate();
    const before = getPlan();

    const res = await generate('2026-02-30');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/today/);
    expect(getPlan()).toEqual(before);
  });

  it('keeps finished work when it rebuilds', async () => {
    addCourse();
    setPrefs();
    await generate();
    const [first] = Object.values(getSchedule()).flat();
    await request(app).patch('/schedule/complete').send({ date: TODAY, taskId: first.id, today: TODAY });

    const res = await generate();

    expect(res.body.taskCount).toBe(1);
    const tasks = Object.values(getSchedule()).flat();
    expect(tasks.filter((t) => t.completed).map((t) => t.id)).toEqual([first.id]);
    expect(tasks).toHaveLength(2);
  });

  it('still returns finished work when everything is finished and the plan is rebuilt', async () => {
    addCourse();
    setPrefs();
    await generate();
    for (const task of Object.values(getSchedule()).flat()) {
      await request(app).patch('/schedule/complete').send({ date: TODAY, taskId: task.id, today: TODAY });
    }

    const res = await generate();
    expect(res.body).toMatchObject({ ok: true, taskCount: 0, daysCount: 0 });

    const schedule = await request(app).get('/schedule');
    expect(schedule.status).toBe(200);
    expect(Object.values(schedule.body).flat().every((t) => t.completed)).toBe(true);
  });

  it("warnings match the spec's JSON shape", async () => {
    addCourse({
      modules: [
        {
          name: 'Arrays',
          concepts: [
            { name: 'A', difficulty: 2 },
            { name: 'B', difficulty: 2 },
            { name: 'C', difficulty: 2 },
          ],
          assessmentDates: [{ type: 'exam', date: '2026-07-07', description: 'Midterm' }],
        },
      ],
    });
    setPrefs({ availableDays: ['Monday'], dailyHours: 1 });

    const res = await generate();

    expect(res.body.warnings).toEqual({
      assessments: [
        {
          courseId: 'cs101',
          courseName: 'Data Structures',
          type: 'exam',
          date: '2026-07-07',
          description: 'Midterm',
          conceptCount: 2,
        },
      ],
      fix: { action: 'increase_hours', dailyHours: 3 },
    });
  });
});

describe('GET /schedule/warnings', () => {
  it('returns no warnings before anything is set up', async () => {
    const res = await request(app).get('/schedule/warnings').query({ today: TODAY });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ assessments: [], fix: null });
  });

  it('reports assessments the saved plan cannot cover', async () => {
    addCourse({
      modules: [
        {
          name: 'Arrays',
          concepts: [
            { name: 'A', difficulty: 2 },
            { name: 'B', difficulty: 2 },
          ],
          assessmentDates: [{ type: 'quiz', date: '2026-07-07', description: '' }],
        },
      ],
    });
    setPrefs({ availableDays: ['Monday'], dailyHours: 1 });
    await generate();

    const res = await request(app).get('/schedule/warnings').query({ today: TODAY });

    expect(res.status).toBe(200);
    expect(res.body.assessments).toHaveLength(1);
    expect(res.body.assessments[0]).toMatchObject({ courseId: 'cs101', type: 'quiz', conceptCount: 1 });
    expect(res.body.fix).toEqual({ action: 'increase_hours', dailyHours: 2 });
  });

  it('rejects a malformed date with 400', async () => {
    const res = await request(app).get('/schedule/warnings').query({ today: 'tomorrow' });
    expect(res.status).toBe(400);
  });
});

describe('PATCH /schedule/complete', () => {
  it('returns 400 when date or taskId is missing', async () => {
    const res = await request(app).patch('/schedule/complete').send({ date: TODAY });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('date and taskId are required.');
  });

  it('returns 404 for an unknown task', async () => {
    const res = await request(app)
      .patch('/schedule/complete')
      .send({ date: TODAY, taskId: 'nonexistent', today: TODAY });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Task not found.');
  });

  it('marks the task finished on the date the browser sends', async () => {
    const task = await plannedTask();

    const res = await request(app)
      .patch('/schedule/complete')
      .send({ date: TODAY, taskId: task.id, today: '2026-07-08' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(getFinished()).toEqual([
      { conceptId: task.id, difficulty: task.difficulty, finishedOn: '2026-07-08' },
    ]);
  });

  it('takes a finished mark back', async () => {
    const task = await plannedTask();
    const send = (completed) => request(app)
      .patch('/schedule/complete')
      .send({ date: TODAY, taskId: task.id, today: TODAY, completed });
    await send(true);
    const res = await send(false);
    expect(res.status).toBe(200);
    expect(getFinished()).toEqual([]);
    expect(Object.values(getSchedule()).flat().find((t) => t.id === task.id).completed).toBe(false);
  });

  it('marks a task done after it moved to another day', async () => {
    const task = await plannedTask();
    await generate('2026-07-13'); // rebuilt a week later: the task now sits on a new date
    const moved = Object.entries(getSchedule()).find(([, tasks]) => tasks.some((t) => t.id === task.id));
    expect(moved[0]).not.toBe(TODAY);

    const res = await request(app)
      .patch('/schedule/complete')
      .send({ date: TODAY, taskId: task.id, today: '2026-07-13' });

    expect(res.status).toBe(200);
    expect(getFinished().map((f) => f.conceptId)).toContain(task.id);
  });

  it('rejects a malformed date with 400 and finishes nothing', async () => {
    const task = await plannedTask();

    const res = await request(app)
      .patch('/schedule/complete')
      .send({ date: TODAY, taskId: task.id, today: '2026-13-01' });

    expect(res.status).toBe(400);
    expect(getFinished()).toEqual([]);
  });
});

describe('PATCH /schedule/move', () => {
  const move = (body) => request(app).patch('/schedule/move').send({ today: TODAY, ...body });
  const dayOf = (id) => getPlan().find((entry) => entry.conceptId === id)?.date;

  it('puts the task last on the chosen day', async () => {
    const task = await plannedTask();
    const res = await move({ taskId: task.id, date: '2026-07-09' });
    expect(res.status).toBe(200);
    expect(dayOf(task.id)).toBe('2026-07-09');
    expect(getSchedule()['2026-07-09'].at(-1).id).toBe(task.id);
  });

  it('refuses a day that has passed or does not exist, and changes nothing', async () => {
    const task = await plannedTask();
    const before = getPlan();
    for (const date of ['2026-07-05', '2026-02-30', undefined]) {
      expect((await move({ taskId: task.id, date })).status).toBe(400);
    }
    expect(getPlan()).toEqual(before);
  });

  it('answers 404 for finished or unknown work', async () => {
    const task = await plannedTask();
    await request(app).patch('/schedule/complete').send({ date: TODAY, taskId: task.id, today: TODAY });
    expect((await move({ taskId: task.id, date: '2026-07-09' })).status).toBe(404);
    expect((await move({ taskId: 'nope', date: '2026-07-09' })).status).toBe(404);
  });
});
