const os = require('os');
const fs = require('fs');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-sched-test-'));
process.env.DATA_DIR = tmpDir;

const request = require('supertest');
const express = require('express');
const scheduleRouter = require('../routes/schedule');
const { generateSchedule, toDateStr } = require('../services/scheduler');

const app = express();
app.use(express.json());
app.use('/schedule', scheduleRouter);

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

afterEach(() => {
  const files = ['schedule.json', 'preferences.json'];
  for (const f of files) {
    const p = path.join(tmpDir, f);
    if (fs.existsSync(p)) fs.rmSync(p);
  }
  const cd = path.join(tmpDir, 'courses');
  if (fs.existsSync(cd)) fs.rmSync(cd, { recursive: true });
});

// ── Pure function tests ──────────────────────────────────────────────────────

const SAMPLE_COURSE = {
  id: 'cs101',
  name: 'Data Structures',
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

const SAMPLE_PREFS = {
  availableDays: ['Monday', 'Wednesday', 'Friday'],
  dailyHours: 2,
  courseModes: { cs101: 'on-pace' },
};

describe('generateSchedule (pure)', () => {
  it('returns an object keyed by YYYY-MM-DD strings', () => {
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01');
    expect(typeof schedule).toBe('object');
    const keys = Object.keys(schedule);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(k).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('only schedules on available days', () => {
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01');
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const allowed = new Set(SAMPLE_PREFS.availableDays);
    for (const dateStr of Object.keys(schedule)) {
      const d = new Date(dateStr + 'T12:00:00');
      expect(allowed.has(dayNames[d.getDay()])).toBe(true);
    }
  });

  it('places all concepts in the schedule', () => {
    const totalConcepts = SAMPLE_COURSE.modules.reduce(
      (sum, m) => sum + m.concepts.length,
      0
    );
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01');
    const scheduled = Object.values(schedule).flat().length;
    expect(scheduled).toBe(totalConcepts);
  });

  it('respects the daily hours budget when multiple tasks fit', () => {
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01');
    const dailyMinutes = SAMPLE_PREFS.dailyHours * 60;
    for (const tasks of Object.values(schedule)) {
      if (tasks.length === 1) continue; // single oversized task is allowed on its own day
      const used = tasks.reduce((sum, t) => sum + t.difficulty * 30, 0);
      expect(used).toBeLessThanOrEqual(dailyMinutes);
    }
  });

  it('never skips a concept because it is too hard to fit the budget', () => {
    // With 30 min/day a difficulty-2 task (60 min) exceeds the budget,
    // but every concept must still be scheduled rather than silently dropped.
    const tightPrefs = { availableDays: ['Monday'], dailyHours: 0.5, courseModes: {} };
    const schedule = generateSchedule([SAMPLE_COURSE], tightPrefs, '2026-06-01');
    const totalConcepts = SAMPLE_COURSE.modules.reduce((s, m) => s + m.concepts.length, 0);
    const scheduled = Object.values(schedule).flat().length;
    expect(scheduled).toBe(totalConcepts);
  });

  it('returns empty object when no courses provided', () => {
    const schedule = generateSchedule([], SAMPLE_PREFS, '2026-06-01');
    expect(schedule).toEqual({});
  });

  it('returns empty object when no available days', () => {
    const prefs = { ...SAMPLE_PREFS, availableDays: [] };
    const schedule = generateSchedule([SAMPLE_COURSE], prefs, '2026-06-01');
    expect(schedule).toEqual({});
  });

  it('each task has required fields', () => {
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01');
    for (const tasks of Object.values(schedule)) {
      for (const t of tasks) {
        expect(t).toHaveProperty('id');
        expect(t).toHaveProperty('conceptName');
        expect(t).toHaveProperty('courseName');
        expect(t).toHaveProperty('courseId');
        expect(t).toHaveProperty('difficulty');
        expect(t).toHaveProperty('completed', false);
        // Internal scheduling fields should be stripped
        expect(t).not.toHaveProperty('moduleIndex');
        expect(t).not.toHaveProperty('moduleDeadline');
        expect(t).not.toHaveProperty('mode');
      }
    }
  });

  it('prioritises concepts with near-term deadlines', () => {
    const courseWithDeadlines = {
      id: 'c1',
      name: 'Test',
      modules: [
        {
          name: 'Late Module',
          concepts: [{ name: 'Late concept', difficulty: 1 }],
          assessmentDates: [{ type: 'exam', date: '2099-12-31', description: '' }],
        },
        {
          name: 'Early Module',
          concepts: [{ name: 'Early concept', difficulty: 1 }],
          assessmentDates: [{ type: 'exam', date: '2099-07-01', description: '' }],
        },
      ],
    };
    const prefs = { availableDays: ['Monday'], dailyHours: 1, courseModes: {} };
    const schedule = generateSchedule([courseWithDeadlines], prefs, '2026-06-01');
    const allTasks = Object.values(schedule).flat();
    const earlyIdx = allTasks.findIndex((t) => t.conceptName === 'Early concept');
    const lateIdx = allTasks.findIndex((t) => t.conceptName === 'Late concept');
    expect(earlyIdx).toBeLessThan(lateIdx);
  });
});

// ── Completion preservation (prevSchedule) ───────────────────────────────────

describe('generateSchedule — completion preservation via prevSchedule', () => {
  it('schedules every concept when prevSchedule is omitted (unchanged default behavior)', () => {
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01');
    const totalConcepts = SAMPLE_COURSE.modules.reduce((s, m) => s + m.concepts.length, 0);
    const scheduled = Object.values(schedule).flat().length;
    expect(scheduled).toBe(totalConcepts);
  });

  it('does not reschedule a concept marked completed in prevSchedule', () => {
    const prevSchedule = {
      '2026-05-01': [
        {
          id: 'old-1',
          conceptName: 'Dynamic arrays',
          courseName: 'Data Structures',
          courseId: 'cs101',
          difficulty: 2,
          completed: true,
        },
      ],
    };
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01', prevSchedule);
    const allTasks = Object.values(schedule).flat();
    expect(allTasks.some((t) => t.conceptName === 'Dynamic arrays')).toBe(false);
    // The other two concepts in the course are unaffected.
    expect(allTasks.some((t) => t.conceptName === 'Sorting')).toBe(true);
    expect(allTasks.some((t) => t.conceptName === 'Binary search tree')).toBe(true);
  });

  it('does not skip a task that is present in prevSchedule but not completed', () => {
    const prevSchedule = {
      '2026-05-01': [
        { id: 'old-1', conceptName: 'Dynamic arrays', courseId: 'cs101', completed: false },
      ],
    };
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01', prevSchedule);
    const allTasks = Object.values(schedule).flat();
    expect(allTasks.some((t) => t.conceptName === 'Dynamic arrays')).toBe(true);
  });

  it('matches completion by courseId + conceptName, not conceptName alone', () => {
    const otherCourse = {
      id: 'other-course',
      name: 'Other Course',
      modules: [
        { name: 'M', concepts: [{ name: 'Dynamic arrays', difficulty: 1 }], assessmentDates: [] },
      ],
    };
    const prevSchedule = {
      '2026-05-01': [
        { id: 'old-1', conceptName: 'Dynamic arrays', courseId: 'cs101', completed: true },
      ],
    };
    const prefs = {
      ...SAMPLE_PREFS,
      courseModes: { cs101: 'on-pace', 'other-course': 'on-pace' },
    };
    const schedule = generateSchedule(
      [SAMPLE_COURSE, otherCourse],
      prefs,
      '2026-06-01',
      prevSchedule
    );
    const allTasks = Object.values(schedule).flat();
    // cs101's "Dynamic arrays" was completed and is skipped...
    expect(
      allTasks.some((t) => t.conceptName === 'Dynamic arrays' && t.courseId === 'cs101')
    ).toBe(false);
    // ...but the same concept name in a different course is unrelated and still scheduled.
    expect(
      allTasks.some((t) => t.conceptName === 'Dynamic arrays' && t.courseId === 'other-course')
    ).toBe(true);
  });

  it('returns {} when every concept across all courses is already completed', () => {
    const prevSchedule = {
      '2026-05-01': [
        { conceptName: 'Dynamic arrays', courseId: 'cs101', completed: true },
        { conceptName: 'Sorting', courseId: 'cs101', completed: true },
        { conceptName: 'Binary search tree', courseId: 'cs101', completed: true },
      ],
    };
    const schedule = generateSchedule([SAMPLE_COURSE], SAMPLE_PREFS, '2026-06-01', prevSchedule);
    expect(schedule).toEqual({});
  });
});

// ── Route tests ──────────────────────────────────────────────────────────────

function writePrefs(prefs) {
  fs.writeFileSync(path.join(tmpDir, 'preferences.json'), JSON.stringify(prefs));
}

function writeCourse(course) {
  const cd = path.join(tmpDir, 'courses');
  fs.mkdirSync(cd, { recursive: true });
  fs.writeFileSync(path.join(cd, `${course.id}.json`), JSON.stringify(course));
}

function writeSchedule(schedule) {
  fs.writeFileSync(path.join(tmpDir, 'schedule.json'), JSON.stringify(schedule));
}

describe('GET /schedule', () => {
  it('returns 404 when no schedule exists', async () => {
    const res = await request(app).get('/schedule');
    expect(res.status).toBe(404);
  });

  it('returns the schedule when it exists', async () => {
    const sched = { '2026-06-01': [{ id: 'abc', conceptName: 'X', completed: false }] };
    writeSchedule(sched);
    const res = await request(app).get('/schedule');
    expect(res.status).toBe(200);
    expect(res.body['2026-06-01'][0].conceptName).toBe('X');
  });
});

describe('POST /schedule/generate', () => {
  it('returns 400 when no preferences exist', async () => {
    writeCourse(SAMPLE_COURSE);
    const res = await request(app).post('/schedule/generate');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/preferences/i);
  });

  it('returns 400 when no courses exist', async () => {
    writePrefs(SAMPLE_PREFS);
    const res = await request(app).post('/schedule/generate');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/courses/i);
  });

  it('generates and persists schedule, returns counts', async () => {
    writePrefs(SAMPLE_PREFS);
    writeCourse(SAMPLE_COURSE);

    const res = await request(app).post('/schedule/generate');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.taskCount).toBeGreaterThan(0);
    expect(res.body.daysCount).toBeGreaterThan(0);

    // schedule.json should now exist and be parseable
    const p = path.join(tmpDir, 'schedule.json');
    expect(fs.existsSync(p)).toBe(true);
    const saved = JSON.parse(fs.readFileSync(p, 'utf8'));
    expect(typeof saved).toBe('object');
  });

  it('overwrites an existing schedule', async () => {
    writePrefs(SAMPLE_PREFS);
    writeCourse(SAMPLE_COURSE);
    writeSchedule({ '2020-01-01': [] }); // stale

    await request(app).post('/schedule/generate');
    const saved = JSON.parse(fs.readFileSync(path.join(tmpDir, 'schedule.json'), 'utf8'));
    expect(saved['2020-01-01']).toBeUndefined();
  });

  it('preserves completed work from the existing schedule when regenerating', async () => {
    writePrefs(SAMPLE_PREFS);
    writeCourse(SAMPLE_COURSE);
    writeSchedule({
      '2020-01-01': [
        {
          id: 'old-1',
          conceptName: 'Dynamic arrays',
          courseId: 'cs101',
          completed: true,
        },
      ],
    });

    const res = await request(app).post('/schedule/generate');
    expect(res.status).toBe(200);

    const saved = JSON.parse(fs.readFileSync(path.join(tmpDir, 'schedule.json'), 'utf8'));
    const allTasks = Object.values(saved).flat();
    expect(allTasks.some((t) => t.conceptName === 'Dynamic arrays')).toBe(false);
    expect(allTasks.some((t) => t.conceptName === 'Sorting')).toBe(true);
  });
});

describe('PATCH /schedule/complete', () => {
  it('returns 400 when date or taskId missing', async () => {
    const res = await request(app).patch('/schedule/complete').send({ date: '2026-06-01' });
    expect(res.status).toBe(400);
  });

  it('returns 404 when no schedule exists', async () => {
    const res = await request(app)
      .patch('/schedule/complete')
      .send({ date: '2026-06-01', taskId: 'xyz' });
    expect(res.status).toBe(404);
  });

  it('marks the task as completed and persists', async () => {
    const sched = {
      '2026-06-01': [
        { id: 'task-1', conceptName: 'Sorting', completed: false },
        { id: 'task-2', conceptName: 'Trees', completed: false },
      ],
    };
    writeSchedule(sched);

    const res = await request(app)
      .patch('/schedule/complete')
      .send({ date: '2026-06-01', taskId: 'task-1' });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);

    const saved = JSON.parse(fs.readFileSync(path.join(tmpDir, 'schedule.json'), 'utf8'));
    expect(saved['2026-06-01'][0].completed).toBe(true);
    expect(saved['2026-06-01'][1].completed).toBe(false);
  });

  it('returns 404 for unknown taskId', async () => {
    writeSchedule({ '2026-06-01': [{ id: 'task-1', conceptName: 'X', completed: false }] });
    const res = await request(app)
      .patch('/schedule/complete')
      .send({ date: '2026-06-01', taskId: 'nonexistent' });
    expect(res.status).toBe(404);
  });
});
