const request = require('supertest');
const express = require('express');
const gradesRouter = require('../routes/grades');
const { createCourse, deleteCourse } = require('../db/courses');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use(express.json());
app.use('/grades', gradesRouter);

const COURSE_A = {
  id: 'cs101',
  name: 'CS 101',
  modules: [{ name: 'Arrays', concepts: [{ name: 'Sorting', difficulty: 2 }], assessmentDates: [] }],
};

const COURSE_B = {
  id: 'math201',
  name: 'Math 201',
  modules: [],
};

describe('GET /grades', () => {
  it('returns [] when there are no courses', async () => {
    const res = await request(app).get('/grades');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns empty items and null standing for courses without grades', async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B);

    const res = await request(app).get('/grades');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        courseId: 'cs101',
        courseName: 'CS 101',
        target: null,
        items: [],
        standing: {
          current: null,
          gradedWeight: 0,
          totalWeight: 0,
          lowest: null,
          highest: null,
          needed: null,
        },
      },
      {
        courseId: 'math201',
        courseName: 'Math 201',
        target: null,
        items: [],
        standing: {
          current: null,
          gradedWeight: 0,
          totalWeight: 0,
          lowest: null,
          highest: null,
          needed: null,
        },
      },
    ]);
  });
});

describe('PUT /grades/:courseId', () => {
  it('saves items and target, assigns UUIDs, and computes standing', async () => {
    createCourse(COURSE_A);

    const res = await request(app)
      .put('/grades/cs101')
      .send({
        target: 90,
        items: [
          { name: 'Midterm', weight: 50, score: 48, maxScore: 50 },
          { name: 'Final', weight: 50, score: null, maxScore: 100 },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.courseId).toBe('cs101');
    expect(res.body.courseName).toBe('CS 101');
    expect(res.body.target).toBe(90);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.items[1].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.items[0].id).not.toBe(res.body.items[1].id);
    expect(res.body.standing).toEqual({
      current: 96,
      gradedWeight: 50,
      totalWeight: 100,
      lowest: 48,
      highest: 98,
      needed: 84,
    });

    const list = await request(app).get('/grades');
    expect(list.status).toBe(200);
    expect(list.body).toEqual([res.body]);
  });

  it('keeps existing item ids on replace and assigns new ids to additions or foreign ids', async () => {
    createCourse(COURSE_A);
    createCourse(COURSE_B);

    const first = await request(app)
      .put('/grades/cs101')
      .send({
        target: 85,
        items: [
          { name: 'Quiz 1', weight: 20, score: 18, maxScore: 20 },
          { name: 'Quiz 2', weight: 20, score: 16, maxScore: 20 },
        ],
      });
    const [q1, q2] = first.body.items;

    const otherCourse = await request(app)
      .put('/grades/math201')
      .send({ target: null, items: [{ name: 'Homework', weight: 30, score: null, maxScore: 100 }] });
    const foreignId = otherCourse.body.items[0].id;

    // Reorder q2 first, drop q1, reuse q2's id twice, try a foreign id, add a new item.
    const second = await request(app)
      .put('/grades/cs101')
      .send({
        target: null,
        items: [
          { id: q2.id, name: 'Quiz 2 (curved)', weight: 25, score: 22, maxScore: 20 },
          { id: q2.id, name: 'Duplicate id attempt', weight: 25, score: null, maxScore: 100 },
          { id: foreignId, name: 'Foreign id attempt', weight: 50, score: null, maxScore: 100 },
        ],
      });

    expect(second.status).toBe(200);
    expect(second.body.target).toBeNull();
    expect(second.body.items.map((i) => i.name)).toEqual([
      'Quiz 2 (curved)',
      'Duplicate id attempt',
      'Foreign id attempt',
    ]);
    expect(second.body.items[0].id).toBe(q2.id);
    expect(second.body.items[1].id).not.toBe(q2.id);
    expect(second.body.items[2].id).not.toBe(foreignId);
    expect(second.body.items[0].id).not.toBe(q1.id);
  });

  it('clears all items and target when replaced with an empty list and null target', async () => {
    createCourse(COURSE_A);
    await request(app)
      .put('/grades/cs101')
      .send({ target: 90, items: [{ name: 'Exam', weight: 100, score: 95, maxScore: 100 }] });

    const cleared = await request(app)
      .put('/grades/cs101')
      .send({ target: null, items: [] });

    expect(cleared.status).toBe(200);
    expect(cleared.body.target).toBeNull();
    expect(cleared.body.items).toEqual([]);
    expect(cleared.body.standing.current).toBeNull();
  });

  it('returns 404 when the course does not exist', async () => {
    const res = await request(app)
      .put('/grades/missing')
      .send({ target: 90, items: [] });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Course not found.' });
  });

  it('returns 400 for an invalid course id', async () => {
    const res = await request(app)
      .put('/grades/..%2Ffoo')
      .send({ target: 90, items: [] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid course id.' });
  });

  it('rejects bad input with 400 and leaves saved grades unchanged', async () => {
    createCourse(COURSE_A);
    const initial = await request(app)
      .put('/grades/cs101')
      .send({ target: 88, items: [{ name: 'Midterm', weight: 40, score: 35, maxScore: 40 }] });

    const bad = await request(app)
      .put('/grades/cs101')
      .send({ target: 88, items: [{ name: 'Final', weight: 120, score: null, maxScore: 100 }] });

    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/Weight/);

    const after = await request(app).get('/grades');
    expect(after.body).toEqual([initial.body]);
  });

  it('removes grades automatically when a course is deleted', async () => {
    createCourse(COURSE_A);
    await request(app)
      .put('/grades/cs101')
      .send({ target: 90, items: [{ name: 'Exam', weight: 100, score: 92, maxScore: 100 }] });

    deleteCourse('cs101');
    const res = await request(app).get('/grades');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});
