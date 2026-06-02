const os = require('os');
const fs = require('fs');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-chat-test-'));
process.env.DATA_DIR = tmpDir;

jest.mock('../services/gemini');

const { chatSetup } = require('../services/gemini');
const request = require('supertest');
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
