const request = require('supertest');
const express = require('express');
const todosRouter = require('../routes/todos');
const { createCourse, deleteCourse } = require('../db/courses');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use(express.json());
app.use('/todos', todosRouter);

const TODAY = '2026-07-06'; // a Monday

function addCourse(overrides = {}) {
  return createCourse({
    id: 'bio',
    name: 'BIO 110',
    modules: [{ name: 'Cells', concepts: [{ name: 'Mitosis', difficulty: 2 }], assessmentDates: [] }],
    ...overrides,
  });
}

function post(body) {
  return request(app).post('/todos').send({ today: TODAY, ...body });
}

function list(today = TODAY) {
  return request(app).get(`/todos?today=${today}`);
}

describe('GET /todos', () => {
  it('returns an empty list when there are none', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns 400 when today is not a real date', async () => {
    const res = await request(app).get('/todos?today=2026-02-30');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('today must be a real date written as YYYY-MM-DD.');
  });

  it('returns open to-dos and those done in the last 7 days, in day, time, then age order', async () => {
    addCourse();
    const undated = (await post({ title: 'Buy a notebook' })).body;
    const later = (await post({ title: 'Lab report', dueOn: '2026-07-08', dueTime: '17:00', courseId: 'bio' })).body;
    const morning = (await post({ title: 'Office hours', dueOn: '2026-07-08', dueTime: '09:00' })).body;
    const untimed = (await post({ title: 'Read chapter 4', dueOn: '2026-07-08' })).body;
    const overdue = (await post({ title: 'Email TA', dueOn: '2026-07-01' })).body;
    const recent = (await post({ title: 'Print slides', dueOn: TODAY })).body;
    await request(app).patch(`/todos/${recent.id}`).send({ done: true, today: TODAY });
    const old = (await post({ title: 'Old chore', dueOn: '2026-06-20' })).body;
    await request(app).patch(`/todos/${old.id}`).send({ done: true, today: '2026-06-28' });

    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body.map((todo) => todo.id)).toEqual([
      overdue.id, recent.id, morning.id, later.id, untimed.id, undated.id,
    ]);
    expect(res.body.find((todo) => todo.id === later.id)).toEqual({
      id: later.id,
      title: 'Lab report',
      dueOn: '2026-07-08',
      dueTime: '17:00',
      courseId: 'bio',
      courseName: 'BIO 110',
      doneOn: null,
      createdAt: later.createdAt,
    });
    expect(res.body.find((todo) => todo.id === recent.id).doneOn).toBe(TODAY);
    expect(res.body.some((todo) => todo.id === old.id)).toBe(false);
  });

  it('keeps a to-do done 7 days ago and drops one done 8 days ago', async () => {
    const kept = (await post({ title: 'Kept' })).body;
    const dropped = (await post({ title: 'Dropped' })).body;
    await request(app).patch(`/todos/${kept.id}`).send({ done: true, today: '2026-06-29' });
    await request(app).patch(`/todos/${dropped.id}`).send({ done: true, today: '2026-06-28' });

    const res = await list();
    expect(res.body.map((todo) => todo.title)).toEqual(['Kept']);
  });
});

describe('POST /todos', () => {
  it('creates a to-do and returns 201', async () => {
    addCourse();
    const res = await post({
      title: '  Essay draft  ',
      dueOn: '2026-07-10',
      dueTime: '21:30',
      courseId: 'bio',
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: 'Essay draft',
      dueOn: '2026-07-10',
      dueTime: '21:30',
      courseId: 'bio',
      courseName: 'BIO 110',
      doneOn: null,
    });
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('accepts a to-do with no day, time or course', async () => {
    const res = await post({ title: 'Think about electives' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      dueOn: null, dueTime: null, courseId: null, courseName: null, doneOn: null,
    });
  });

  it('returns 400 when the title is missing, empty or too long', async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ title: '   ' })).body.error).toMatch(/title/i);
    expect((await post({ title: 'x'.repeat(301) })).status).toBe(400);
    expect((await post({ title: 'x'.repeat(300) })).status).toBe(201);
  });

  it('returns 400 when a time is given without a day', async () => {
    const res = await post({ title: 'Call home', dueTime: '18:00' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/day/i);
  });

  it('returns 400 when the day or time is not real', async () => {
    expect((await post({ title: 'Quiz', dueOn: '2026-02-30' })).status).toBe(400);
    expect((await post({ title: 'Quiz', dueOn: TODAY, dueTime: '24:00' })).status).toBe(400);
    expect((await post({ title: 'Quiz', dueOn: TODAY, dueTime: '9:00' })).status).toBe(400);
  });

  it('returns 404 when the course does not exist', async () => {
    const res = await post({ title: 'Lab', courseId: 'missing' });
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/course/i);
  });
});

describe('PATCH /todos/:id', () => {
  it('updates the title, day, time and course', async () => {
    addCourse();
    const created = (await post({ title: 'Draft' })).body;

    const res = await request(app).patch(`/todos/${created.id}`).send({
      title: 'Final draft',
      dueOn: TODAY,
      dueTime: '16:00',
      courseId: 'bio',
      today: TODAY,
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: created.id,
      title: 'Final draft',
      dueOn: TODAY,
      dueTime: '16:00',
      courseId: 'bio',
      courseName: 'BIO 110',
    });
  });

  it('clears the day, and the time with it', async () => {
    const created = (await post({ title: 'Draft', dueOn: TODAY, dueTime: '16:00' })).body;
    const res = await request(app).patch(`/todos/${created.id}`).send({ dueOn: null, today: TODAY });
    expect(res.status).toBe(200);
    expect(res.body.dueOn).toBeNull();
    expect(res.body.dueTime).toBeNull();
  });

  it('marks a to-do done on today, and can reopen it', async () => {
    const created = (await post({ title: 'Draft' })).body;

    const done = await request(app).patch(`/todos/${created.id}`).send({ done: true, today: TODAY });
    expect(done.status).toBe(200);
    expect(done.body.doneOn).toBe(TODAY);

    const open = await request(app).patch(`/todos/${created.id}`).send({ done: false, today: TODAY });
    expect(open.body.doneOn).toBeNull();
  });

  it('returns 400 when a time would be left without a day', async () => {
    const created = (await post({ title: 'Draft' })).body;
    const res = await request(app).patch(`/todos/${created.id}`).send({ dueTime: '10:00', today: TODAY });
    expect(res.status).toBe(400);
  });

  it('returns 404 when the to-do or the course is missing', async () => {
    const created = (await post({ title: 'Draft' })).body;
    expect((await request(app).patch('/todos/missing').send({ title: 'X', today: TODAY })).status).toBe(404);
    expect((await request(app).patch(`/todos/${created.id}`).send({ courseId: 'nope', today: TODAY })).status).toBe(404);
  });
});

describe('PUT /todos/:id', () => {
  it('restores a deleted completed to-do with its original id and completion date', async () => {
    addCourse();
    const created = (await post({
      title: 'Lab report', dueOn: '2026-07-08', dueTime: '17:00', courseId: 'bio',
    })).body;
    await request(app).patch(`/todos/${created.id}`).send({ done: true, today: '2026-07-04' });
    await request(app).delete(`/todos/${created.id}`).expect(200);

    const restored = await request(app).put(`/todos/${created.id}`).send({
      title: created.title,
      dueOn: created.dueOn,
      dueTime: created.dueTime,
      courseId: created.courseId,
      doneOn: '2026-07-04',
      createdAt: created.createdAt,
      today: TODAY,
    });

    expect(restored.status).toBe(200);
    expect(restored.body).toEqual({ ...created, doneOn: '2026-07-04' });
    expect((await list()).body).toEqual([restored.body]);
  });

  it('returns the same to-do when restore is retried', async () => {
    const created = (await post({ title: 'Essay' })).body;
    await request(app).patch(`/todos/${created.id}`).send({ done: true, today: '2026-07-04' });
    await request(app).delete(`/todos/${created.id}`).expect(200);
    const body = {
      title: created.title, dueOn: created.dueOn, dueTime: created.dueTime,
      courseId: created.courseId, doneOn: '2026-07-04', createdAt: created.createdAt, today: TODAY,
    };

    const first = await request(app).put(`/todos/${created.id}`).send(body);
    const second = await request(app).put(`/todos/${created.id}`).send(body);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect((await list()).body).toHaveLength(1);
  });

  it('takes any text an import allows as the time it was added', async () => {
    const res = await request(app).put('/todos/kept').send({ title: 'Draft', createdAt: 'last week', today: TODAY });
    expect(res.status).toBe(200);
    expect(res.body.createdAt).toBe('last week');
  });

  it.each(['a%20b', 'a..b', '%C3%A9'])('refuses the id %s, which an import would refuse', async (id) => {
    const res = await request(app).put(`/todos/${id}`).send({ title: 'Draft', createdAt: '2026-07-01', today: TODAY });
    expect(res.status).toBe(400);
    expect((await list()).body).toEqual([]);
  });
});

describe('DELETE /todos/:id', () => {
  it('removes the to-do', async () => {
    const created = (await post({ title: 'Draft' })).body;
    const res = await request(app).delete(`/todos/${created.id}`);
    expect(res.status).toBe(200);
    expect((await list()).body).toEqual([]);
  });

  it('returns 404 when it is already gone', async () => {
    const res = await request(app).delete('/todos/missing');
    expect(res.status).toBe(404);
  });
});

describe('when a course is deleted', () => {
  it('keeps the to-do and clears its course', async () => {
    addCourse();
    const created = (await post({ title: 'Lab', courseId: 'bio' })).body;
    deleteCourse('bio');

    const res = await list();
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ id: created.id, courseId: null, courseName: null });
  });
});
