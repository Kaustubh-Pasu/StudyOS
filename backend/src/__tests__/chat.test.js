const os = require('os');
const fs = require('fs');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-chat-test-'));
process.env.DATA_DIR = tmpDir;

jest.mock('../services/ai');

const { chatSetup, chatReschedule } = require('../services/ai');
const request = require('supertest');
const { ProviderError } = require('../services/providers/errors');
const express = require('express');
const chatRouter = require('../routes/chat');
const prefsRouter = require('../routes/preferences');
const scheduleRouter = require('../routes/schedule');

const app = express();
app.use(express.json());
app.use('/chat', chatRouter);
app.use('/preferences', prefsRouter);
app.use('/schedule', scheduleRouter);

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

afterEach(() => {
  const prefsPath = path.join(tmpDir, 'preferences.json');
  if (fs.existsSync(prefsPath)) fs.rmSync(prefsPath);
});

describe('POST /chat', () => {
  it('returns message and null preferences mid-conversation', async () => {
    chatSetup.mockResolvedValueOnce({ message: 'Which days can you study?', preferences: null });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'Hello' }],
        course: { id: 'cs101', name: 'CS 101' },
      });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Which days can you study?');
    expect(res.body.preferences).toBeNull();
    expect(fs.existsSync(path.join(tmpDir, 'preferences.json'))).toBe(false);
  });

  it('writes preferences.json and returns preferences on completion', async () => {
    chatSetup.mockResolvedValueOnce({
      message: 'All done!',
      preferences: {
        availableDays: ['Monday', 'Wednesday'],
        dailyHours: 2,
        courseModes: { cs101: 'ahead' },
      },
    });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'Yes, that sounds right.' }],
        course: { id: 'cs101', name: 'CS 101' },
      });

    expect(res.status).toBe(200);
    expect(res.body.preferences.availableDays).toEqual(['Monday', 'Wednesday']);

    const written = JSON.parse(fs.readFileSync(path.join(tmpDir, 'preferences.json'), 'utf8'));
    expect(written.availableDays).toEqual(['Monday', 'Wednesday']);
    expect(written.courseModes.cs101).toBe('ahead');
  });

  it('merges courseModes with existing preferences on completion', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'preferences.json'),
      JSON.stringify({
        availableDays: ['Tuesday'],
        dailyHours: 1,
        courseModes: { engl101: 'on-pace' },
      })
    );

    chatSetup.mockResolvedValueOnce({
      message: 'Got it!',
      preferences: {
        availableDays: ['Monday', 'Wednesday'],
        dailyHours: 2,
        courseModes: { cs101: 'ahead' },
      },
    });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'Yes.' }],
        course: { id: 'cs101', name: 'CS 101' },
      });

    expect(res.status).toBe(200);
    const written = JSON.parse(fs.readFileSync(path.join(tmpDir, 'preferences.json'), 'utf8'));
    expect(written.courseModes.engl101).toBe('on-pace');
    expect(written.courseModes.cs101).toBe('ahead');
  });

  it('returns 400 when messages is missing or empty', async () => {
    const res = await request(app)
      .post('/chat')
      .send({ course: { id: 'cs101', name: 'CS 101' } });

    expect(res.status).toBe(400);
  });
});

describe('GET /preferences', () => {
  it('returns 404 when preferences.json does not exist', async () => {
    const res = await request(app).get('/preferences');
    expect(res.status).toBe(404);
  });

  it('returns preferences when file exists', async () => {
    const prefs = { availableDays: ['Monday'], dailyHours: 2, courseModes: {} };
    fs.writeFileSync(path.join(tmpDir, 'preferences.json'), JSON.stringify(prefs));

    const res = await request(app).get('/preferences');
    expect(res.status).toBe(200);
    expect(res.body.availableDays).toEqual(['Monday']);
  });
});

describe('POST /schedule/generate', () => {
  it('returns 400 when preferences are missing', async () => {
    const res = await request(app).post('/schedule/generate');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/preferences/i);
  });
});

// ── helpers used by reschedule tests ──────────────────────────────────────
function writeCourse(dir, courseId, courseObj) {
  const cd = path.join(dir, 'courses');
  fs.mkdirSync(cd, { recursive: true });
  fs.writeFileSync(path.join(cd, `${courseId}.json`), JSON.stringify(courseObj));
}

const SAMPLE_COURSE = {
  id: 'cs101',
  name: 'CS 101',
  modules: [
    {
      name: 'Arrays',
      concepts: [{ name: 'Dynamic arrays', difficulty: 2 }],
      assessmentDates: [],
    },
  ],
};

const SAMPLE_PREFS = {
  availableDays: ['Monday', 'Wednesday', 'Friday'],
  dailyHours: 2,
  courseModes: { cs101: 'on-pace' },
};

describe('POST /chat with mode=reschedule', () => {
  beforeEach(() => {
    fs.writeFileSync(
      path.join(tmpDir, 'preferences.json'),
      JSON.stringify(SAMPLE_PREFS),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'schedule.json'),
      JSON.stringify({
        '2025-01-20': [
          {
            id: 'task-1',
            conceptName: 'Dynamic arrays',
            courseName: 'CS 101',
            difficulty: 2,
            completed: false,
          },
        ],
      }),
    );
    writeCourse(tmpDir, 'cs101', SAMPLE_COURSE);
  });

  afterEach(() => {
    const cd = path.join(tmpDir, 'courses');
    if (fs.existsSync(cd)) fs.rmSync(cd, { recursive: true });
    const sp = path.join(tmpDir, 'schedule.json');
    if (fs.existsSync(sp)) fs.rmSync(sp);
  });

  it('returns message with no diff when action is "none"', async () => {
    chatReschedule.mockResolvedValueOnce({
      message: 'What would you like to change?',
      action: 'none',
      preferenceUpdates: null,
      rescheduleFromDate: null,
    });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: "I'd like to reschedule." }],
        mode: 'reschedule',
      });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('What would you like to change?');
    expect(res.body.diff).toBeUndefined();
  });

  it('regenerates schedule and returns diff when action is "reschedule"', async () => {
    chatReschedule.mockResolvedValueOnce({
      message: 'Rescheduling from today.',
      action: 'reschedule',
      preferenceUpdates: null,
      rescheduleFromDate: '2025-01-20',
    });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'I missed 3 days.' }],
        mode: 'reschedule',
      });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Rescheduling from today.');
    expect(res.body.diff).toBeDefined();
    expect(typeof res.body.diff.newTotal).toBe('number');
    expect(typeof res.body.diff.oldTotal).toBe('number');
  });

  it('updates preferences.json and returns diff when action is "update_preferences"', async () => {
    const updatedPrefs = {
      availableDays: ['Monday', 'Tuesday', 'Wednesday', 'Friday'],
      dailyHours: 3,
      courseModes: { cs101: 'on-pace' },
    };
    chatReschedule.mockResolvedValueOnce({
      message: 'Updated your availability.',
      action: 'update_preferences',
      preferenceUpdates: updatedPrefs,
      rescheduleFromDate: null,
    });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'I can now study Tuesdays too.' }],
        mode: 'reschedule',
      });

    expect(res.status).toBe(200);
    expect(res.body.diff).toBeDefined();

    const written = JSON.parse(
      fs.readFileSync(path.join(tmpDir, 'preferences.json'), 'utf8'),
    );
    expect(written.availableDays).toContain('Tuesday');
    expect(written.dailyHours).toBe(3);
  });

  it('produces empty diff when no courses exist for reschedule', async () => {
    chatReschedule.mockResolvedValueOnce({
      message: 'Rescheduling now.',
      action: 'reschedule',
      preferenceUpdates: null,
      rescheduleFromDate: '2025-01-20',
    });

    // Remove the courses directory so readAllCourses returns []
    const cd = path.join(tmpDir, 'courses');
    if (fs.existsSync(cd)) fs.rmSync(cd, { recursive: true });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'I missed some days.' }],
        mode: 'reschedule',
      });

    expect(res.status).toBe(200);
    expect(res.body.diff).toBeDefined();
    expect(res.body.diff.newTotal).toBe(0);
  });

  it('returns 400 when no preferences exist in reschedule mode', async () => {
    fs.rmSync(path.join(tmpDir, 'preferences.json'));

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'Reschedule please.' }],
        mode: 'reschedule',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/preferences/i);
  });

  it('"reschedule" action preserves completed work and anchors generation to today, ignoring a stale rescheduleFromDate', async () => {
    // Two-concept course so we can prove one is skipped (completed) while the
    // other is still scheduled — a single-concept course would just produce {}.
    writeCourse(tmpDir, 'cs101', {
      id: 'cs101',
      name: 'CS 101',
      modules: [
        {
          name: 'Arrays',
          concepts: [
            { name: 'Dynamic arrays', difficulty: 2 },
            { name: 'Linked lists', difficulty: 2 },
          ],
          assessmentDates: [],
        },
      ],
    });
    fs.writeFileSync(
      path.join(tmpDir, 'schedule.json'),
      JSON.stringify({
        '2020-01-01': [
          {
            id: 'task-1',
            conceptName: 'Dynamic arrays',
            courseName: 'CS 101',
            courseId: 'cs101',
            difficulty: 2,
            completed: true,
          },
        ],
      }),
    );

    chatReschedule.mockResolvedValueOnce({
      message: 'Rescheduling from today.',
      action: 'reschedule',
      preferenceUpdates: null,
      // Deliberately a past date — must NOT be used to seed generation.
      rescheduleFromDate: '2020-01-01',
    });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'I missed a bunch of days.' }],
        mode: 'reschedule',
      });

    expect(res.status).toBe(200);
    const newSchedule = JSON.parse(fs.readFileSync(path.join(tmpDir, 'schedule.json'), 'utf8'));
    const allTasks = Object.values(newSchedule).flat();

    // Completed concept is not re-scheduled...
    expect(allTasks.some((t) => t.conceptName === 'Dynamic arrays')).toBe(false);
    // ...but the incomplete one still is.
    expect(allTasks.some((t) => t.conceptName === 'Linked lists')).toBe(true);

    // No date in the regenerated schedule is in the past.
    const todayStr = new Date().toISOString().split('T')[0];
    for (const dateStr of Object.keys(newSchedule)) {
      expect(dateStr >= todayStr).toBe(true);
    }
  });

  it('"update_preferences" action also preserves completed work and anchors generation to today', async () => {
    writeCourse(tmpDir, 'cs101', {
      id: 'cs101',
      name: 'CS 101',
      modules: [
        {
          name: 'Arrays',
          concepts: [
            { name: 'Dynamic arrays', difficulty: 2 },
            { name: 'Linked lists', difficulty: 2 },
          ],
          assessmentDates: [],
        },
      ],
    });
    fs.writeFileSync(
      path.join(tmpDir, 'schedule.json'),
      JSON.stringify({
        '2020-01-01': [
          {
            id: 'task-1',
            conceptName: 'Dynamic arrays',
            courseName: 'CS 101',
            courseId: 'cs101',
            difficulty: 2,
            completed: true,
          },
        ],
      }),
    );

    chatReschedule.mockResolvedValueOnce({
      message: 'Updated your availability.',
      action: 'update_preferences',
      preferenceUpdates: {
        availableDays: ['Monday', 'Tuesday', 'Wednesday', 'Friday'],
        dailyHours: 3,
        courseModes: { cs101: 'on-pace' },
      },
      rescheduleFromDate: null,
    });

    const res = await request(app)
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'I can study more days now.' }],
        mode: 'reschedule',
      });

    expect(res.status).toBe(200);
    const newSchedule = JSON.parse(fs.readFileSync(path.join(tmpDir, 'schedule.json'), 'utf8'));
    const allTasks = Object.values(newSchedule).flat();

    expect(allTasks.some((t) => t.conceptName === 'Dynamic arrays')).toBe(false);
    expect(allTasks.some((t) => t.conceptName === 'Linked lists')).toBe(true);

    const todayStr = new Date().toISOString().split('T')[0];
    for (const dateStr of Object.keys(newSchedule)) {
      expect(dateStr >= todayStr).toBe(true);
    }
  });
});

describe('POST /chat — AI failures', () => {
  const body = { messages: [{ role: 'user', content: 'Hello' }] };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('passes a provider error on to the user', async () => {
    chatSetup.mockRejectedValueOnce(new ProviderError("Can't reach LM Studio.", 502));
    const res = await request(app).post('/chat').send(body);
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: "Can't reach LM Studio." });
  });

  it('hides unexpected errors', async () => {
    chatSetup.mockRejectedValueOnce(new Error('internal detail'));
    const res = await request(app).post('/chat').send(body);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Chat failed.' });
  });
});
