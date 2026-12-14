const request = require('./helpers/request');
const express = require('express');
const prefsRouter = require('../routes/preferences');
const { savePreferences } = require('../db/preferences');
const { createCourse } = require('../db/courses');
const { useTempData } = require('./helpers/tempData');

useTempData();

const app = express();
app.use('/preferences', prefsRouter);

describe('GET /preferences', () => {
  it('returns 404 when preferences were never saved', async () => {
    const res = await request(app).get('/preferences');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('No preferences found.');
  });

  it('returns the saved preferences with their course modes', async () => {
    createCourse({ id: 'cs101', name: 'CS 101', modules: [] });
    savePreferences({ availableDays: ['Monday'], dailyHours: 2, courseModes: { cs101: 'ahead' } });

    const res = await request(app).get('/preferences');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      availableDays: ['Monday'],
      dailyHours: 2,
      courseModes: { cs101: 'ahead' },
    });
  });
});
