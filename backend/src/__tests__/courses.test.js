const os = require('os');
const fs = require('fs');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-courses-test-'));
process.env.DATA_DIR = tmpDir;

const request = require('supertest');
const express = require('express');
const coursesRouter = require('../routes/courses');

const app = express();
app.use(express.json());
app.use('/courses', coursesRouter);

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

// ── helpers ──────────────────────────────────────────────────────────────────

function writeCourse(course) {
  const cd = path.join(tmpDir, 'courses');
  fs.mkdirSync(cd, { recursive: true });
  fs.writeFileSync(path.join(cd, `${course.id}.json`), JSON.stringify(course));
}

function writePrefs(prefs) {
  fs.writeFileSync(path.join(tmpDir, 'preferences.json'), JSON.stringify(prefs));
}

function writeSchedule(schedule) {
  fs.writeFileSync(path.join(tmpDir, 'schedule.json'), JSON.stringify(schedule));
}

function readSchedule() {
  return JSON.parse(fs.readFileSync(path.join(tmpDir, 'schedule.json'), 'utf8'));
}

function readPrefs() {
  return JSON.parse(fs.readFileSync(path.join(tmpDir, 'preferences.json'), 'utf8'));
}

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

// ── GET /courses ─────────────────────────────────────────────────────────────

describe('GET /courses', () => {
  it('returns [] when the courses directory does not exist', async () => {
    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns a summary with correct counts for a single course', async () => {
    writeCourse(COURSE_A);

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

  it('returns one summary per course file', async () => {
    writeCourse(COURSE_A);
    writeCourse(COURSE_B);

    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body.map((c) => c.id).sort()).toEqual(['cs101', 'engl101']);

    const engl = res.body.find((c) => c.id === 'engl101');
    expect(engl.moduleCount).toBe(1);
    expect(engl.conceptCount).toBe(1);
    expect(engl.assessmentCount).toBe(2);
  });

  it('skips an unreadable course file without failing the whole request', async () => {
    writeCourse(COURSE_A);
    const cd = path.join(tmpDir, 'courses');
    fs.writeFileSync(path.join(cd, 'broken.json'), '{ not valid json');

    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].id).toBe('cs101');
  });

  it('includes nextAssessment: the soonest future dated assessment across a course\'s modules', async () => {
    writeCourse(COURSE_A);
    writeCourse(COURSE_B);

    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);

    const cs101 = res.body.find((c) => c.id === 'cs101');
    expect(cs101.nextAssessment).toEqual({ type: 'exam', date: '2099-12-01', description: 'Midterm' });

    // engl101 has two future quizzes — the earlier one wins.
    const engl101 = res.body.find((c) => c.id === 'engl101');
    expect(engl101.nextAssessment).toEqual({ type: 'quiz', date: '2099-11-01', description: '' });
  });

  it('returns null nextAssessment for a course with no upcoming dated assessments', async () => {
    writeCourse({
      id: 'hist200',
      name: 'History 200',
      createdAt: '2026-01-01T00:00:00.000Z',
      modules: [
        {
          name: 'Ancient history',
          concepts: [{ name: 'Rome', difficulty: 2 }],
          assessmentDates: [{ type: 'quiz', date: '2020-01-01', description: 'long past' }],
        },
        {
          name: 'Medieval history',
          concepts: [{ name: 'Feudalism', difficulty: 3 }],
          assessmentDates: [],
        },
      ],
    });

    const res = await request(app).get('/courses');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nextAssessment).toBeNull();
  });
});

// ── GET /courses/:id ─────────────────────────────────────────────────────────

describe('GET /courses/:id', () => {
  it('returns the full course JSON, including modules', async () => {
    writeCourse(COURSE_A);

    const res = await request(app).get('/courses/cs101');
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('cs101');
    expect(res.body.name).toBe('CS 101');
    expect(res.body.modules).toHaveLength(2);
    expect(res.body.modules[0].name).toBe('Arrays');
    expect(res.body.modules[0].concepts).toHaveLength(2);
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
    // Same rationale as the equivalent DELETE test: a literal ".." segment is
    // normalized away before the request reaches the handler, but "...." is not
    // a recognized dot-segment and survives to prove the explicit `..`-substring
    // check rejects it.
    const res = await request(app).get('/courses/....');
    expect(res.status).toBe(400);
  });
});

// ── DELETE /courses/:id ──────────────────────────────────────────────────────

describe('DELETE /courses/:id', () => {
  it('deletes the course file and returns ok', async () => {
    writeCourse(COURSE_A);

    const res = await request(app).delete('/courses/cs101');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(fs.existsSync(path.join(tmpDir, 'courses', 'cs101.json'))).toBe(false);
  });

  it('returns 404 when the course does not exist', async () => {
    const res = await request(app).delete('/courses/nonexistent');
    expect(res.status).toBe(404);
  });

  it('returns 400 for a path-traversal id using an encoded slash', async () => {
    const res = await request(app).delete('/courses/..%2Ffoo');
    expect(res.status).toBe(400);
  });

  it('returns 400 for an id containing ".." even though every character is individually allowed', async () => {
    // A literal bare ".." segment gets collapsed by standard URL dot-segment
    // normalization before the request is ever sent (RFC 3986 remove_dot_segments),
    // so it can't reach the handler over real HTTP and isn't a reachable attack
    // surface. "...." is not a recognized dot-segment, so it survives the request
    // unchanged and proves the explicit `..`-substring check (not just the
    // character-class regex, which would allow a dots-only string) rejects it.
    const res = await request(app).delete('/courses/....');
    expect(res.status).toBe(400);
  });

  it('just deletes the course file when no preferences exist', async () => {
    writeCourse(COURSE_A);

    const res = await request(app).delete('/courses/cs101');
    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(tmpDir, 'courses', 'cs101.json'))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, 'preferences.json'))).toBe(false);
  });

  it('drops the deleted course from preferences.courseModes', async () => {
    writeCourse(COURSE_A);
    writeCourse(COURSE_B);
    writePrefs({
      availableDays: ['Monday', 'Wednesday'],
      dailyHours: 2,
      courseModes: { cs101: 'on-pace', engl101: 'ahead' },
    });

    const res = await request(app).delete('/courses/cs101');
    expect(res.status).toBe(200);

    const prefs = readPrefs();
    expect(prefs.courseModes).not.toHaveProperty('cs101');
    expect(prefs.courseModes.engl101).toBe('ahead');
  });

  it('regenerates schedule.json from the remaining courses, preserving completion', async () => {
    writeCourse(COURSE_A);
    writeCourse(COURSE_B);
    writePrefs({
      availableDays: ['Monday', 'Wednesday', 'Friday'],
      dailyHours: 3,
      courseModes: { cs101: 'on-pace', engl101: 'on-pace' },
    });
    writeSchedule({
      '2020-01-01': [
        {
          id: 't1',
          conceptName: 'Thesis statements',
          courseName: 'English 101',
          courseId: 'engl101',
          difficulty: 2,
          completed: true,
        },
      ],
    });

    const res = await request(app).delete('/courses/cs101');
    expect(res.status).toBe(200);

    const schedule = readSchedule();
    const allTasks = Object.values(schedule).flat();
    // cs101 is gone entirely.
    expect(allTasks.some((t) => t.courseId === 'cs101')).toBe(false);
    // engl101's already-completed concept is not re-scheduled.
    expect(allTasks.some((t) => t.conceptName === 'Thesis statements')).toBe(false);
  });

  it('deletes schedule.json when the last course is removed', async () => {
    writeCourse(COURSE_A);
    writePrefs({
      availableDays: ['Monday'],
      dailyHours: 2,
      courseModes: { cs101: 'on-pace' },
    });
    writeSchedule({ '2020-01-01': [{ id: 't1', conceptName: 'X', completed: false }] });

    const res = await request(app).delete('/courses/cs101');
    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(tmpDir, 'schedule.json'))).toBe(false);
  });
});
