const os = require('os');
const fs = require('fs');
const path = require('path');

// Set DATA_DIR before any module loads (routes use process.env.DATA_DIR at call time)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-settings-test-'));
process.env.DATA_DIR = tmpDir;

const request = require('supertest');
const express = require('express');
const settingsRouter = require('../routes/settings');

const app = express();
app.use(express.json());
app.use('/settings', settingsRouter);

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

afterEach(() => {
  const p = path.join(tmpDir, 'settings.json');
  if (fs.existsSync(p)) fs.rmSync(p);
});

// ── GET /settings ────────────────────────────────────────────────────────────

describe('GET /settings', () => {
  it('returns hasGeminiKey:false and model:null when no settings file exists', async () => {
    const res = await request(app).get('/settings');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ hasGeminiKey: false, model: null });
  });

  it('never returns the raw key', async () => {
    await request(app).put('/settings').send({ geminiApiKey: 'sk-super-secret' });

    const res = await request(app).get('/settings');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ hasGeminiKey: true, model: null });
    expect(JSON.stringify(res.body)).not.toContain('sk-super-secret');
  });
});

// ── PUT /settings ────────────────────────────────────────────────────────────

describe('PUT /settings', () => {
  it('rejects a missing geminiApiKey with 400', async () => {
    const res = await request(app).put('/settings').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('rejects an empty geminiApiKey with 400', async () => {
    const res = await request(app).put('/settings').send({ geminiApiKey: '' });
    expect(res.status).toBe(400);
  });

  it('rejects a whitespace-only geminiApiKey with 400', async () => {
    const res = await request(app).put('/settings').send({ geminiApiKey: '   ' });
    expect(res.status).toBe(400);
  });

  it('saves a key and round-trips through GET', async () => {
    const putRes = await request(app).put('/settings').send({ geminiApiKey: 'sk-test-123' });
    expect(putRes.status).toBe(200);
    expect(putRes.body).toEqual({ hasGeminiKey: true, model: null });

    const getRes = await request(app).get('/settings');
    expect(getRes.status).toBe(200);
    expect(getRes.body).toEqual({ hasGeminiKey: true, model: null });
  });

  it('saves and round-trips an optional model override', async () => {
    const putRes = await request(app)
      .put('/settings')
      .send({ geminiApiKey: 'sk-test-123', model: 'gemini-1.5-pro' });
    expect(putRes.status).toBe(200);
    expect(putRes.body).toEqual({ hasGeminiKey: true, model: 'gemini-1.5-pro' });

    const getRes = await request(app).get('/settings');
    expect(getRes.body).toEqual({ hasGeminiKey: true, model: 'gemini-1.5-pro' });
  });

  it('writes settings.json atomically, leaving no leftover .tmp file', async () => {
    await request(app).put('/settings').send({ geminiApiKey: 'sk-test-123' });

    const settingsPath = path.join(tmpDir, 'settings.json');
    expect(fs.existsSync(settingsPath)).toBe(true);
    expect(fs.existsSync(`${settingsPath}.tmp`)).toBe(false);

    const onDisk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(onDisk.geminiApiKey).toBe('sk-test-123');
  });

  it('merges a new key into existing settings, preserving a previously saved model', async () => {
    await request(app)
      .put('/settings')
      .send({ geminiApiKey: 'sk-first', model: 'gemini-1.5-pro' });

    const res = await request(app).put('/settings').send({ geminiApiKey: 'sk-second' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ hasGeminiKey: true, model: 'gemini-1.5-pro' });
  });

  it('creates the data directory on first write when it does not already exist', async () => {
    fs.rmSync(tmpDir, { recursive: true });

    const res = await request(app).put('/settings').send({ geminiApiKey: 'sk-test-123' });
    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(tmpDir, 'settings.json'))).toBe(true);
  });
});
