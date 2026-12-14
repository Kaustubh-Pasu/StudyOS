jest.mock('../services/ai');

const request = require('./helpers/request');
const express = require('express');
const { chatSetup, chatReschedule } = require('../services/ai');
const { ProviderError } = require('../services/providers/errors');
const chatRouter = require('../routes/chat');
const { createCourse } = require('../db/courses');
const { getPreferences, savePreferences } = require('../db/preferences');
const { getPlan, getFinished, getSchedule, completeConcept } = require('../db/plan');
const { rebuildPlan } = require('../services/planner');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use(express.json());
app.use('/chat', chatRouter);

const TODAY = '2026-07-06'; // a Monday
const ALL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

beforeEach(() => {
  chatSetup.mockReset();
  chatReschedule.mockReset();
});

function addCourse(id = 'cs101', concepts = ['Dynamic arrays', 'Linked lists']) {
  return createCourse({
    id,
    name: id.toUpperCase(),
    modules: [
      {
        name: 'Arrays',
        concepts: concepts.map((name) => ({ name, difficulty: 2 })),
        assessmentDates: [],
      },
    ],
  });
}

function setPrefs(overrides = {}) {
  savePreferences({ availableDays: ALL_DAYS, dailyHours: 2, courseModes: {}, ...overrides });
}

function send(body) {
  return request(app).post('/chat').send(body);
}

function rescheduleRequest(overrides = {}) {
  return send({
    messages: [{ role: 'user', content: 'I missed some days.' }],
    mode: 'reschedule',
    today: TODAY,
    ...overrides,
  });
}

function aiAnswer(overrides = {}) {
  return {
    message: 'Rescheduling.',
    action: 'reschedule',
    preferenceUpdates: null,
    rescheduleFromDate: null,
    ...overrides,
  };
}

describe('POST /chat — setup', () => {
  const body = {
    messages: [{ role: 'user', content: 'Hello' }],
    course: { id: 'cs101', name: 'CS 101' },
  };

  it('returns message and null preferences mid-conversation', async () => {
    chatSetup.mockResolvedValueOnce({ message: 'Which days can you study?', preferences: null });

    const res = await send(body);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Which days can you study?');
    expect(res.body.preferences).toBeNull();
    expect(getPreferences()).toBeNull();
  });

  it('saves preferences and returns them on completion', async () => {
    addCourse('cs101');
    chatSetup.mockResolvedValueOnce({
      message: 'All done!',
      preferences: {
        availableDays: ['Monday', 'Wednesday'],
        dailyHours: 2,
        courseModes: { cs101: 'ahead' },
      },
    });

    const res = await send(body);

    expect(res.status).toBe(200);
    expect(res.body.preferences.availableDays).toEqual(['Monday', 'Wednesday']);
    expect(getPreferences()).toEqual({
      availableDays: ['Monday', 'Wednesday'],
      dailyHours: 2,
      courseModes: { cs101: 'ahead' },
    });
  });

  it('keeps the modes of other courses on completion', async () => {
    addCourse('engl101');
    addCourse('cs101');
    setPrefs({ availableDays: ['Tuesday'], dailyHours: 1, courseModes: { engl101: 'on-pace' } });
    chatSetup.mockResolvedValueOnce({
      message: 'Got it!',
      preferences: { availableDays: ['Monday'], dailyHours: 2, courseModes: { cs101: 'ahead' } },
    });

    await send(body);

    expect(getPreferences().courseModes).toEqual({ engl101: 'on-pace', cs101: 'ahead' });
  });

  it('treats missing courseModes as empty', async () => {
    addCourse('cs101');
    chatSetup.mockResolvedValueOnce({
      message: 'Done.',
      preferences: { availableDays: ['Monday'], dailyHours: 2, courseModes: null },
    });

    const res = await send(body);

    expect(res.status).toBe(200);
    expect(getPreferences()).toEqual({ availableDays: ['Monday'], dailyHours: 2, courseModes: {} });
  });

  it('returns 400 when messages is missing or empty', async () => {
    const res = await send({ course: { id: 'cs101', name: 'CS 101' } });
    expect(res.status).toBe(400);
  });

  it('rejects an invalid today before calling the AI', async () => {
    const res = await send({ ...body, today: '2026-02-30' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/today/);
    expect(chatSetup).not.toHaveBeenCalled();
  });
});

describe('POST /chat — reschedule', () => {
  it('returns the message with no diff when the action is "none"', async () => {
    addCourse();
    setPrefs();
    chatReschedule.mockResolvedValueOnce(aiAnswer({ message: 'What would you like to change?', action: 'none' }));

    const res = await rescheduleRequest();

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('What would you like to change?');
    expect(res.body.diff).toBeUndefined();
    expect(res.body.warnings).toBeUndefined();
    expect(getPlan()).toEqual([]);
  });

  it('rebuilds the plan and returns a diff and warnings on "reschedule"', async () => {
    addCourse();
    setPrefs();
    rebuildPlan(TODAY);
    chatReschedule.mockResolvedValueOnce(aiAnswer());

    const res = await rescheduleRequest({ today: '2026-07-13' });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Rescheduling.');
    expect(res.body.diff).toEqual({
      oldTotal: 2,
      newTotal: 2,
      newRange: { start: '2026-07-13', end: '2026-07-13' },
    });
    expect(res.body.warnings).toEqual({ assessments: [], fix: null });
  });

  it('saves preferences, rebuilds and returns a diff on "update_preferences"', async () => {
    addCourse();
    setPrefs({ availableDays: ['Monday'], dailyHours: 1, courseModes: { cs101: 'on-pace' } });
    rebuildPlan(TODAY);
    chatReschedule.mockResolvedValueOnce(
      aiAnswer({
        action: 'update_preferences',
        preferenceUpdates: {
          availableDays: ['Monday', 'Tuesday'],
          dailyHours: 3,
          courseModes: { cs101: 'ahead' },
        },
      })
    );

    const res = await rescheduleRequest();

    expect(res.status).toBe(200);
    expect(getPreferences()).toEqual({
      availableDays: ['Monday', 'Tuesday'],
      dailyHours: 3,
      courseModes: { cs101: 'ahead' },
    });
    expect(res.body.diff).toMatchObject({ oldTotal: 2, newTotal: 2 });
    expect(res.body.warnings).toBeDefined();
  });

  it('shows the AI the upcoming days counted from the date the browser sends', async () => {
    addCourse();
    setPrefs();
    rebuildPlan('2026-07-06');
    chatReschedule.mockResolvedValueOnce(aiAnswer({ action: 'none' }));

    await rescheduleRequest({ today: '2026-07-07' });

    const summary = chatReschedule.mock.calls[0][2];
    expect(summary.totalTasks).toBe(2);
    expect(summary.upcoming).toEqual([]); // everything is planned on 2026-07-06
  });

  it('returns 400 when no preferences exist', async () => {
    addCourse();

    const res = await rescheduleRequest();

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No preferences found. Complete setup first.');
    expect(chatReschedule).not.toHaveBeenCalled();
  });

  it('returns 400 and keeps the old preferences when no plan can be built', async () => {
    setPrefs({ availableDays: ['Monday'], dailyHours: 1 });
    chatReschedule.mockResolvedValueOnce(
      aiAnswer({
        action: 'update_preferences',
        preferenceUpdates: { availableDays: ['Friday'], dailyHours: 5, courseModes: {} },
      })
    );

    const res = await rescheduleRequest();

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No courses found. Upload a syllabus first.');
    expect(getPreferences()).toMatchObject({ availableDays: ['Monday'], dailyHours: 1 });
  });

  it('returns 400 and keeps the old plan and preferences when no study day is left', async () => {
    addCourse();
    setPrefs();
    rebuildPlan(TODAY);
    const planBefore = getPlan();
    chatReschedule.mockResolvedValueOnce(
      aiAnswer({
        action: 'update_preferences',
        preferenceUpdates: { availableDays: [], dailyHours: 2, courseModes: {} },
      })
    );

    const res = await rescheduleRequest();

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Choose at least one study day.');
    expect(getPlan()).toEqual(planBefore);
    expect(getPreferences().availableDays).toEqual(ALL_DAYS);
  });

  it('keeps finished work and plans from the date the browser sends, ignoring rescheduleFromDate', async () => {
    const course = addCourse();
    setPrefs();
    rebuildPlan('2020-01-01');
    completeConcept(course.modules[0].concepts[0].id, '2020-01-01');
    chatReschedule.mockResolvedValueOnce(aiAnswer({ rescheduleFromDate: '2020-01-01' }));

    const res = await rescheduleRequest();

    expect(res.status).toBe(200);
    const schedule = getSchedule();
    const tasks = Object.values(schedule).flat();
    expect(tasks.filter((t) => t.conceptName === 'Dynamic arrays')).toHaveLength(1);
    expect(tasks.find((t) => t.conceptName === 'Dynamic arrays').completed).toBe(true);
    expect(getPlan().every((p) => p.date >= TODAY)).toBe(true);
    expect(getPlan()).toHaveLength(1);
  });

  it('keeps a task finished while the AI was answering', async () => {
    const course = addCourse();
    setPrefs();
    rebuildPlan(TODAY);
    const [first] = course.modules[0].concepts;
    chatReschedule.mockImplementationOnce(async () => {
      completeConcept(first.id, TODAY); // the user ticks a task off during the wait
      return aiAnswer();
    });

    const res = await rescheduleRequest();

    expect(res.status).toBe(200);
    expect(getFinished().map((f) => f.conceptId)).toEqual([first.id]);
    const tasks = Object.values(getSchedule()).flat();
    expect(tasks.filter((t) => t.id === first.id)).toEqual([expect.objectContaining({ completed: true })]);
    expect(res.body.diff).toMatchObject({ oldTotal: 1, newTotal: 1 });
  });

  it('rejects an invalid today before calling the AI', async () => {
    addCourse();
    setPrefs();

    const res = await rescheduleRequest({ today: 'yesterday' });

    expect(res.status).toBe(400);
    expect(chatReschedule).not.toHaveBeenCalled();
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
    const res = await send(body);
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: "Can't reach LM Studio." });
  });

  it('hides unexpected errors', async () => {
    chatSetup.mockRejectedValueOnce(new Error('internal detail'));
    const res = await send(body);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Chat failed.' });
  });
});
