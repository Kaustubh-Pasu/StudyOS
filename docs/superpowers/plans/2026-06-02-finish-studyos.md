# StudyOS — Finish & Ship Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Feature 5 (chatbot rescheduler), fix Docker, clean up dead Python code, and ensure the full test suite passes so the app runs end-to-end locally.

**Architecture:** The real stack is Vite+React frontend → Node.js/Express backend → Gemini API → local JSON files. The rescheduler extends `/chat` with a `mode: 'reschedule'` field: Gemini extracts intent (missed days or preference changes), then the backend re-runs the existing deterministic `generateSchedule()` and returns a diff. The UI surfaces this as a modal from the Schedule view.

**Tech Stack:** Node.js 20, Express 4, @google/generative-ai, Vite 5, React 18, Jest + Supertest, Docker + nginx

---

## File Map

### Create
- `frontend/src/components/RescheduleModal.jsx` — modal chat UI for rescheduler
- `frontend/Dockerfile` — multi-stage Vite build → nginx serve
- `frontend/nginx.conf` — SPA fallback config for nginx

### Modify
- `backend/src/services/gemini.js` — add `chatReschedule()` and `validateRescheduleResponse()`
- `backend/src/routes/chat.js` — add reschedule mode handling + helpers
- `backend/src/__tests__/gemini.test.js` — add `chatReschedule` tests
- `backend/src/__tests__/chat.test.js` — add reschedule mode tests
- `frontend/src/components/ScheduleView.jsx` — add Reschedule button + modal
- `frontend/src/index.css` — add modal styles
- `backend/Dockerfile` — replace Python Dockerfile with Node.js
- `docker-compose.yml` — fix to use Node.js backend + Vite frontend
- `.gitignore` — add `backend/data/`, `backend/node_modules/`

### Delete (Python dead code)
- `backend/main.py`
- `backend/config.py`
- `backend/entrypoint.sh`
- `backend/requirements.txt`
- `backend/__init__.py`
- `backend/db/` (entire directory)
- `backend/middleware/` (entire directory)
- `backend/models/` (entire directory)
- `backend/routers/` (Python routers)
- `backend/services/` (Python services: claude.py, pdf_parser.py, plan_generator.py)
- `backend/.env.example` (Python-era, superseded by root `.env.example`)

---

## Task 1: Remove Python/FastAPI dead code + fix .gitignore

**Files:**
- Delete: `backend/main.py`, `backend/config.py`, `backend/entrypoint.sh`, `backend/requirements.txt`, `backend/__init__.py`
- Delete dirs: `backend/db/`, `backend/middleware/`, `backend/models/`, `backend/routers/`, `backend/services/`
- Delete: `backend/.env.example`
- Modify: `.gitignore`

- [ ] **Step 1: Delete Python backend files**

```bash
cd /Users/kp/Projects/StudyOS
rm backend/main.py backend/config.py backend/entrypoint.sh backend/requirements.txt backend/__init__.py backend/.env.example
rm -rf backend/db backend/middleware backend/models backend/routers backend/services
```

- [ ] **Step 2: Fix .gitignore — remove Next.js/Python noise, add Node backend entries**

Replace `.gitignore` with:

```gitignore
# ── Node ─────────────────────────────────────────────────────
node_modules/
backend/node_modules/
frontend/node_modules/

# ── Build output ─────────────────────────────────────────────
frontend/dist/

# ── Runtime data ─────────────────────────────────────────────
backend/data/

# ── Environment files ────────────────────────────────────────
.env
.env.*
!.env.example
backend/.env
backend/.env.*

# ── OS / editor ──────────────────────────────────────────────
.DS_Store
Thumbs.db
.vscode/
.idea/
*.swp
*.swo

# ── Claude Code ──────────────────────────────────────────────
.claude/
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "chore: remove Python/FastAPI dead code, fix .gitignore"
```

Expected: commit succeeds, `git status` is clean.

---

## Task 2: Add `chatReschedule` to gemini.js (TDD)

**Files:**
- Modify: `backend/src/services/gemini.js`
- Modify: `backend/src/__tests__/gemini.test.js`

- [ ] **Step 1: Write the failing tests — add to `backend/src/__tests__/gemini.test.js`**

Add after the existing `chatSetup` describe block (keep all existing tests intact):

```javascript
describe('chatReschedule', () => {
  const prefs = {
    availableDays: ['Monday', 'Wednesday'],
    dailyHours: 2,
    courseModes: { 'cs101': 'on-pace' },
  };
  const summary = {
    totalTasks: 30,
    dateRange: { start: '2025-01-20', end: '2025-04-15' },
    upcoming: [],
  };

  it('returns message with action "none" mid-conversation', async () => {
    mockSendMessage.mockResolvedValueOnce({
      response: {
        text: () => JSON.stringify({
          message: 'What would you like to change?',
          action: 'none',
          preferenceUpdates: null,
          rescheduleFromDate: null,
        }),
      },
    });

    const result = await chatReschedule(
      [{ role: 'user', content: "I'd like to adjust my schedule." }],
      prefs,
      summary,
    );

    expect(result.message).toBe('What would you like to change?');
    expect(result.action).toBe('none');
    expect(result.preferenceUpdates).toBeNull();
    expect(result.rescheduleFromDate).toBeNull();
  });

  it('returns action "reschedule" with a YYYY-MM-DD date when user missed days', async () => {
    mockSendMessage.mockResolvedValueOnce({
      response: {
        text: () => JSON.stringify({
          message: 'Got it, rescheduling from Feb 10.',
          action: 'reschedule',
          preferenceUpdates: null,
          rescheduleFromDate: '2025-02-10',
        }),
      },
    });

    const result = await chatReschedule(
      [{ role: 'user', content: 'I missed last Monday and Tuesday.' }],
      prefs,
      summary,
    );

    expect(result.action).toBe('reschedule');
    expect(result.rescheduleFromDate).toBe('2025-02-10');
  });

  it('returns action "update_preferences" with a full preferenceUpdates object', async () => {
    const updatedPrefs = {
      availableDays: ['Monday', 'Tuesday', 'Thursday'],
      dailyHours: 3,
      courseModes: { 'cs101': 'ahead' },
    };
    mockSendMessage.mockResolvedValueOnce({
      response: {
        text: () => JSON.stringify({
          message: 'Updated your availability.',
          action: 'update_preferences',
          preferenceUpdates: updatedPrefs,
          rescheduleFromDate: null,
        }),
      },
    });

    const result = await chatReschedule(
      [{ role: 'user', content: 'I can now study Tuesdays too.' }],
      prefs,
      summary,
    );

    expect(result.action).toBe('update_preferences');
    expect(result.preferenceUpdates.availableDays).toContain('Tuesday');
    expect(result.preferenceUpdates.dailyHours).toBe(3);
  });

  it('retries and succeeds when first response is not valid JSON', async () => {
    mockSendMessage
      .mockResolvedValueOnce({ response: { text: () => 'not json' } })
      .mockResolvedValueOnce({
        response: {
          text: () => JSON.stringify({
            message: 'Retry response.',
            action: 'none',
            preferenceUpdates: null,
            rescheduleFromDate: null,
          }),
        },
      });

    const result = await chatReschedule(
      [{ role: 'user', content: 'Hello' }],
      prefs,
      summary,
    );

    expect(result.message).toBe('Retry response.');
    expect(mockSendMessage).toHaveBeenCalledTimes(2);
  });
});
```

Also add `chatReschedule` to the import at the top of the test file:
```javascript
const { parseModuleSupplement, chatSetup, chatReschedule } = require('../services/gemini');
```

- [ ] **Step 2: Run the tests to confirm they fail**

```bash
cd /Users/kp/Projects/StudyOS/backend && npm test -- --testPathPattern=gemini
```

Expected: FAIL — `chatReschedule is not a function`

- [ ] **Step 3: Implement `chatReschedule` in `backend/src/services/gemini.js`**

Add the following before `module.exports` at the bottom of gemini.js:

```javascript
const VALID_ACTIONS = new Set(['none', 'reschedule', 'update_preferences']);

function validateRescheduleResponse(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Reschedule response must be a JSON object');
  }
  if (typeof data.message !== 'string') throw new Error('Response missing message string');
  if (!VALID_ACTIONS.has(data.action)) {
    throw new Error('action must be "none", "reschedule", or "update_preferences"');
  }
  if (data.action === 'reschedule' && data.rescheduleFromDate !== null) {
    if (
      typeof data.rescheduleFromDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data.rescheduleFromDate)
    ) {
      throw new Error('rescheduleFromDate must be a YYYY-MM-DD string or null');
    }
  }
  if (data.action === 'update_preferences' && data.preferenceUpdates !== null) {
    validateChatResponse({ message: 'check', preferences: data.preferenceUpdates });
  }
}

function chatRescheduleSystemPrompt(preferences, scheduleSummary) {
  return `You are a study schedule assistant. A student wants to adjust their existing study plan.

Current preferences:
${JSON.stringify(preferences, null, 2)}

Schedule summary:
${JSON.stringify(scheduleSummary, null, 2)}

Respond ONLY with valid JSON — no markdown, no code fences, no text outside the JSON:
{"message":"your reply","action":"none","preferenceUpdates":null,"rescheduleFromDate":null}

Possible action values:
- "none" — still gathering info or nothing to change
- "reschedule" — user missed days; re-run schedule from a given date
- "update_preferences" — user changed availability/hours/modes

Rules:
- For missed days: set action "reschedule", rescheduleFromDate to the first missed date (YYYY-MM-DD)
- For preference changes: set action "update_preferences", preferenceUpdates to the FULL merged preferences object (existing + changes). Shape: {"availableDays":[...],"dailyHours":N,"courseModes":{"id":"on-pace|ahead"}}
- Confirm the change in your message before setting a non-"none" action
- Keep action "none" while still gathering info`;
}

async function chatReschedule(messages, preferences, scheduleSummary) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('chatReschedule requires at least one message');
  }
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    systemInstruction: chatRescheduleSystemPrompt(preferences, scheduleSummary),
  });

  const history = messages.slice(0, -1).map((m) => ({
    role: m.role,
    parts: [{ text: m.content }],
  }));
  const lastContent = messages[messages.length - 1].content;

  const first = await model.startChat({ history }).sendMessage(lastContent);
  try {
    const data = extractJSON(first.response.text());
    validateRescheduleResponse(data);
    return data;
  } catch (err) {
    console.warn('First reschedule chat parse failed:', err.message, '— retrying');
  }

  const retryContent = `${lastContent}\n\nIMPORTANT: Respond ONLY with raw JSON:\n{"message":"reply","action":"none","preferenceUpdates":null,"rescheduleFromDate":null}`;
  const retry = await model.startChat({ history }).sendMessage(retryContent);
  const data = extractJSON(retry.response.text());
  validateRescheduleResponse(data);
  return data;
}
```

Update `module.exports` at the bottom:
```javascript
module.exports = { parseSyllabus, parseModuleSupplement, chatSetup, chatReschedule };
```

- [ ] **Step 4: Run the tests to confirm they pass**

```bash
cd /Users/kp/Projects/StudyOS/backend && npm test -- --testPathPattern=gemini
```

Expected: all gemini tests PASS

- [ ] **Step 5: Commit**

```bash
cd /Users/kp/Projects/StudyOS
git add backend/src/services/gemini.js backend/src/__tests__/gemini.test.js
git commit -m "feat: add chatReschedule to gemini service with tests"
```

---

## Task 3: Extend `/chat` endpoint with reschedule mode (TDD)

**Files:**
- Modify: `backend/src/routes/chat.js`
- Modify: `backend/src/__tests__/chat.test.js`

- [ ] **Step 1: Write the failing tests — add to `backend/src/__tests__/chat.test.js`**

At the top of chat.test.js, update the import to also destructure `chatReschedule`:
```javascript
const { chatSetup, chatReschedule } = require('../services/gemini');
```

Add a `beforeEach` helper and new describe block after the existing tests:

```javascript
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
          { id: 'task-1', conceptName: 'Dynamic arrays', courseName: 'CS 101', difficulty: 2, completed: false },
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

    // Preferences file should be updated
    const written = JSON.parse(fs.readFileSync(path.join(tmpDir, 'preferences.json'), 'utf8'));
    expect(written.availableDays).toContain('Tuesday');
    expect(written.dailyHours).toBe(3);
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
});
```

- [ ] **Step 2: Run the tests to confirm they fail**

```bash
cd /Users/kp/Projects/StudyOS/backend && npm test -- --testPathPattern=chat
```

Expected: FAIL — `chatReschedule is not a function` or route returns 400/500

- [ ] **Step 3: Implement reschedule mode in `backend/src/routes/chat.js`**

Replace the entire contents of `backend/src/routes/chat.js` with:

```javascript
const express = require('express');
const fs = require('fs');
const path = require('path');
const { chatSetup, chatReschedule } = require('../services/gemini');
const { generateSchedule } = require('../services/scheduler');

const router = express.Router();

const VALID_ROLES = new Set(['user', 'model']);

function dataDir() {
  return process.env.DATA_DIR || path.join(process.cwd(), 'data');
}

function prefsFilePath() {
  const base = dataDir();
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, 'preferences.json');
}

function schedulePath() {
  return path.join(dataDir(), 'schedule.json');
}

function coursesDir() {
  return path.join(dataDir(), 'courses');
}

function readPrefs(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function buildScheduleSummary(schedule) {
  const dates = Object.keys(schedule).sort();
  const total = Object.values(schedule).reduce((s, tasks) => s + tasks.length, 0);
  const today = new Date().toISOString().split('T')[0];
  const upcoming = dates
    .filter((d) => d >= today)
    .slice(0, 7)
    .map((d) => ({ date: d, taskCount: schedule[d].length }));
  return {
    totalTasks: total,
    dateRange: dates.length > 0 ? { start: dates[0], end: dates[dates.length - 1] } : null,
    upcoming,
  };
}

function readAllCourses() {
  const cd = coursesDir();
  if (!fs.existsSync(cd)) return [];
  return fs
    .readdirSync(cd)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(cd, f), 'utf8')));
}

function writeScheduleAtomic(schedule) {
  const p = schedulePath();
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(schedule, null, 2));
  fs.renameSync(tmp, p);
}

function computeDiff(oldSchedule, newSchedule) {
  const oldTotal = Object.values(oldSchedule).reduce((s, t) => s + t.length, 0);
  const newTotal = Object.values(newSchedule).reduce((s, t) => s + t.length, 0);
  const newDates = Object.keys(newSchedule).sort();
  return {
    oldTotal,
    newTotal,
    newRange:
      newDates.length > 0 ? { start: newDates[0], end: newDates[newDates.length - 1] } : null,
  };
}

// NOTE: concurrent POSTs could race on the read-modify-write below.
// Acceptable for a local single-user app.
router.post('/', async (req, res) => {
  try {
    const { messages, course, mode } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages must be a non-empty array.' });
    }

    for (const msg of messages) {
      if (typeof msg.content !== 'string' || !VALID_ROLES.has(msg.role)) {
        return res
          .status(400)
          .json({ error: 'Each message must have a valid role and string content.' });
      }
    }

    if (mode === 'reschedule') {
      const prefsPath = prefsFilePath();
      if (!fs.existsSync(prefsPath)) {
        return res
          .status(400)
          .json({ error: 'No preferences found. Complete setup first.' });
      }

      const prefs = readPrefs(prefsPath);
      const schedPath = schedulePath();
      const oldSchedule = fs.existsSync(schedPath)
        ? JSON.parse(fs.readFileSync(schedPath, 'utf8'))
        : {};
      const summary = buildScheduleSummary(oldSchedule);

      const result = await chatReschedule(messages, prefs, summary);

      if (result.action === 'update_preferences' && result.preferenceUpdates) {
        const mergedModes = { ...prefs.courseModes, ...result.preferenceUpdates.courseModes };
        const newPrefs = { ...result.preferenceUpdates, courseModes: mergedModes };

        const tmpPath = prefsPath + '.tmp';
        fs.writeFileSync(tmpPath, JSON.stringify(newPrefs, null, 2));
        fs.renameSync(tmpPath, prefsPath);

        const todayStr = new Date().toISOString().split('T')[0];
        const courses = readAllCourses();
        const newSchedule = generateSchedule(courses, newPrefs, todayStr);
        writeScheduleAtomic(newSchedule);
        result.diff = computeDiff(oldSchedule, newSchedule);
      } else if (result.action === 'reschedule') {
        const fromDate =
          result.rescheduleFromDate || new Date().toISOString().split('T')[0];
        const courses = readAllCourses();
        const newSchedule = generateSchedule(courses, prefs, fromDate);
        writeScheduleAtomic(newSchedule);
        result.diff = computeDiff(oldSchedule, newSchedule);
      }

      return res.json(result);
    }

    // ── Setup mode (existing behaviour) ─────────────────────────────────────
    const prefsPath = prefsFilePath();
    const existingPrefs = fs.existsSync(prefsPath) ? readPrefs(prefsPath) : null;

    const geminiResult = await chatSetup(messages, course || null, existingPrefs);

    if (geminiResult.preferences) {
      const mergedCourseModes = existingPrefs?.courseModes
        ? { ...existingPrefs.courseModes, ...geminiResult.preferences.courseModes }
        : geminiResult.preferences.courseModes;

      const toWrite = { ...geminiResult.preferences, courseModes: mergedCourseModes };

      const tmpPath = prefsPath + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(toWrite, null, 2));
      fs.renameSync(tmpPath, prefsPath);
    }

    res.json(geminiResult);
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: 'Chat failed.' });
  }
});

module.exports = router;
```

- [ ] **Step 4: Run the tests to confirm they pass**

```bash
cd /Users/kp/Projects/StudyOS/backend && npm test -- --testPathPattern=chat
```

Expected: all chat tests PASS (both old and new)

- [ ] **Step 5: Run the full backend test suite**

```bash
cd /Users/kp/Projects/StudyOS/backend && npm test
```

Expected: all tests PASS

- [ ] **Step 6: Commit**

```bash
cd /Users/kp/Projects/StudyOS
git add backend/src/routes/chat.js backend/src/__tests__/chat.test.js
git commit -m "feat: extend /chat with reschedule mode — Gemini intent extraction + diff"
```

---

## Task 4: Build `RescheduleModal.jsx` (frontend)

**Files:**
- Create: `frontend/src/components/RescheduleModal.jsx`
- Modify: `frontend/src/index.css`

- [ ] **Step 1: Create `frontend/src/components/RescheduleModal.jsx`**

```jsx
import { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../lib/api';

export default function RescheduleModal({ open, onClose, onRescheduled }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [diff, setDiff] = useState(null);
  const bottomRef = useRef(null);
  const didSeedRef = useRef(false);
  const msgIdRef = useRef(0);

  // Seed the conversation when the modal opens for the first time.
  useEffect(() => {
    if (!open || didSeedRef.current) return;
    didSeedRef.current = true;
    sendMessages([{ role: 'user', content: "I'd like to adjust my study schedule." }]).then(
      (data) => {
        if (!data) return;
        setMessages([{ role: 'model', content: data.message, id: msgIdRef.current++ }]);
      },
    );
  }, [open]);

  // Reset all state when the modal closes so it starts fresh next time.
  useEffect(() => {
    if (!open) {
      setMessages([]);
      setInput('');
      setError(null);
      setDiff(null);
      didSeedRef.current = false;
      msgIdRef.current = 0;
    }
  }, [open]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendMessages(msgs) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: msgs.map(({ role, content }) => ({ role, content })),
          mode: 'reschedule',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chat failed.');
      return data;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function handleSend(e) {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMsg = { role: 'user', content: input.trim(), id: msgIdRef.current++ };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput('');

    const data = await sendMessages(newMessages);
    if (!data) return;

    setMessages((prev) => [
      ...prev,
      { role: 'model', content: data.message, id: msgIdRef.current++ },
    ]);

    if (data.diff) {
      setDiff(data.diff);
      onRescheduled();
    }
  }

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Reschedule Assistant"
    >
      <div className="modal">
        <div className="modal-header">
          <h2>Reschedule Assistant</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="chat-thread modal-chat-thread" role="log" aria-live="polite">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`chat-bubble ${
                m.role === 'user' ? 'chat-bubble--user' : 'chat-bubble--bot'
              }`}
            >
              {m.content}
            </div>
          ))}
          {loading && (
            <div
              className="chat-bubble chat-bubble--bot chat-bubble--loading"
              aria-label="Assistant is typing"
            >
              …
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <p className="error" role="alert" style={{ margin: '0 1.25rem 0.5rem' }}>
            {error}
          </p>
        )}

        {diff ? (
          <div className="diff-summary">
            Schedule updated — {diff.newTotal} tasks
            {diff.newRange
              ? ` scheduled from ${diff.newRange.start} to ${diff.newRange.end}`
              : ''}
            .
          </div>
        ) : (
          <form onSubmit={handleSend} className="chat-form modal-chat-form">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type your reply…"
              aria-label="Message"
              disabled={loading}
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={loading || !input.trim()}
            >
              Send
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Add modal styles to `frontend/src/index.css`**

Append to the end of `frontend/src/index.css`:

```css
/* ── Modal ────────────────────────────────────────────────── */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: 1rem;
}

.modal {
  background: #fff;
  border-radius: 12px;
  width: 100%;
  max-width: 500px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.15);
  overflow: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #e8e8e8;
  flex-shrink: 0;
}

.modal-header h2 {
  font-size: 1.05rem;
  font-weight: 700;
  margin: 0;
}

.modal-close {
  background: none;
  border: none;
  font-size: 1.4rem;
  cursor: pointer;
  color: #777;
  padding: 0 0.25rem;
  line-height: 1;
}

.modal-close:hover {
  color: #111;
}

.modal-chat-thread {
  flex: 1;
  overflow-y: auto;
  padding: 1rem 1.25rem;
  min-height: 150px;
}

.modal-chat-form {
  padding: 0.75rem 1.25rem 1rem;
  border-top: 1px solid #e8e8e8;
  flex-shrink: 0;
}

.diff-summary {
  margin: 0.75rem 1.25rem 1rem;
  padding: 0.75rem 1rem;
  background: #f0fdf4;
  border: 1px solid #a7f3d0;
  border-radius: 8px;
  font-size: 0.9rem;
  color: #065f46;
  flex-shrink: 0;
}
```

- [ ] **Step 3: Commit**

```bash
cd /Users/kp/Projects/StudyOS
git add frontend/src/components/RescheduleModal.jsx frontend/src/index.css
git commit -m "feat: add RescheduleModal component with modal styles"
```

---

## Task 5: Wire RescheduleModal into ScheduleView

**Files:**
- Modify: `frontend/src/components/ScheduleView.jsx`

- [ ] **Step 1: Update `frontend/src/components/ScheduleView.jsx`**

Replace the entire file with:

```jsx
import { useState, useEffect } from 'react';
import { API_BASE } from '../lib/api';
import RescheduleModal from './RescheduleModal';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDate(dateStr) {
  return new Date(dateStr + 'T12:00:00');
}

function formatDate(dateStr) {
  const d = parseDate(dateStr);
  return `${DAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
}

function shiftDate(dateStr, delta) {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + delta);
  return toDateStr(d);
}

const DIFFICULTY_LABELS = ['', '●', '●●', '●●●', '●●●●', '●●●●●'];

export default function ScheduleView({ onAddCourse }) {
  const todayStr = toDateStr(new Date());
  const [schedule, setSchedule] = useState(null);
  const [viewDate, setViewDate] = useState(todayStr);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);

  function fetchSchedule() {
    setLoading(true);
    setError(null);
    fetch(`${API_BASE}/schedule`)
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load schedule.');
        return r.json();
      })
      .then((data) => setSchedule(data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchSchedule();
  }, []);

  async function markComplete(taskId) {
    setCompleting(taskId);
    try {
      const res = await fetch(`${API_BASE}/schedule/complete`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: viewDate, taskId }),
      });
      if (!res.ok) throw new Error('Failed to mark complete.');
      setSchedule((prev) => ({
        ...prev,
        [viewDate]: prev[viewDate].map((t) =>
          t.id === taskId ? { ...t, completed: true } : t,
        ),
      }));
    } catch {
      // non-fatal — task stays uncompleted
    } finally {
      setCompleting(null);
    }
  }

  function handleRescheduled() {
    // Re-fetch the schedule after a successful reschedule
    fetchSchedule();
  }

  if (loading) {
    return (
      <div className="screen">
        <p className="subtitle">Loading schedule…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <h1>My Schedule</h1>
        <p className="error">{error}</p>
      </div>
    );
  }

  const tasks = schedule?.[viewDate] ?? [];
  const isToday = viewDate === todayStr;
  const completedCount = tasks.filter((t) => t.completed).length;
  const allDone = tasks.length > 0 && completedCount === tasks.length;

  const scheduledDates = Object.keys(schedule || {}).sort();
  const hasPrev = scheduledDates.some((d) => d < viewDate);
  const hasNext = scheduledDates.some((d) => d > viewDate);

  function goToPrev() {
    const prev = [...scheduledDates].reverse().find((d) => d < viewDate);
    setViewDate(prev ?? shiftDate(viewDate, -1));
  }

  function goToNext() {
    const next = scheduledDates.find((d) => d > viewDate);
    setViewDate(next ?? shiftDate(viewDate, 1));
  }

  return (
    <>
      <div className="screen">
        <div className="schedule-header">
          <h1>My Schedule</h1>
          <button
            className="btn-reschedule"
            onClick={() => setModalOpen(true)}
            aria-label="Open reschedule assistant"
          >
            Reschedule
          </button>
        </div>

        <div className="date-nav">
          <button
            className="date-nav-btn"
            onClick={goToPrev}
            aria-label="Previous day"
            disabled={!hasPrev && viewDate <= todayStr}
          >
            ←
          </button>
          <span className="date-nav-label">
            {isToday && <span className="today-badge">Today · </span>}
            {formatDate(viewDate)}
          </span>
          <button
            className="date-nav-btn"
            onClick={goToNext}
            aria-label="Next day"
            disabled={
              !hasNext &&
              viewDate >= (scheduledDates[scheduledDates.length - 1] ?? viewDate)
            }
          >
            →
          </button>
        </div>

        {tasks.length === 0 ? (
          <div className="empty-day">
            <p>No study tasks scheduled for this day.</p>
            {scheduledDates.length === 0 && (
              <p style={{ marginTop: '0.5rem' }}>
                <button className="btn-primary" onClick={onAddCourse}>
                  Add a course
                </button>
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="progress-row">
              <span className="progress-text">
                {completedCount} / {tasks.length} complete
              </span>
              {allDone && <span className="all-done-badge">All done!</span>}
            </div>

            <div className="task-list">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className={`task-card${task.completed ? ' task-card--done' : ''}`}
                >
                  <div className="task-info">
                    <span className="task-name">{task.conceptName}</span>
                    <span className="task-meta">
                      {task.courseName}
                      <span
                        className="difficulty-dots"
                        title={`Difficulty ${task.difficulty}/5`}
                        aria-label={`Difficulty ${task.difficulty} out of 5`}
                      >
                        {DIFFICULTY_LABELS[task.difficulty] ?? task.difficulty}
                      </span>
                    </span>
                  </div>
                  {task.completed ? (
                    <span className="done-check" aria-label="Completed">
                      ✓
                    </span>
                  ) : (
                    <button
                      className="btn-complete"
                      onClick={() => markComplete(task.id)}
                      disabled={completing === task.id}
                      aria-label={`Mark "${task.conceptName}" complete`}
                    >
                      {completing === task.id ? '…' : 'Done'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <RescheduleModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onRescheduled={handleRescheduled}
      />
    </>
  );
}
```

- [ ] **Step 2: Add `.schedule-header` and `.btn-reschedule` styles to `frontend/src/index.css`**

Append to the end of `frontend/src/index.css`:

```css
/* ── Schedule header ──────────────────────────────────────── */
.schedule-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 0.4rem;
}

.schedule-header h1 {
  margin-bottom: 0;
}

.btn-reschedule {
  font-family: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  color: #555;
  background: none;
  border: 1px solid #d0d0d0;
  border-radius: 6px;
  padding: 0.3rem 0.75rem;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s;
  white-space: nowrap;
}

.btn-reschedule:hover {
  border-color: #888;
  color: #111;
}
```

- [ ] **Step 3: Commit**

```bash
cd /Users/kp/Projects/StudyOS
git add frontend/src/components/ScheduleView.jsx frontend/src/index.css
git commit -m "feat: wire RescheduleModal into ScheduleView"
```

---

## Task 6: Fix Docker setup

**Files:**
- Replace: `backend/Dockerfile`
- Create: `frontend/Dockerfile`
- Create: `frontend/nginx.conf`
- Replace: `docker-compose.yml`
- Update: `.env.example`

- [ ] **Step 1: Replace `backend/Dockerfile` with Node.js version**

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY src ./src
EXPOSE 3001
ENV NODE_ENV=production
CMD ["node", "src/index.js"]
```

- [ ] **Step 2: Create `frontend/nginx.conf`**

```nginx
server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

- [ ] **Step 3: Create `frontend/Dockerfile`**

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_BASE=http://localhost:3001
ENV VITE_API_BASE=$VITE_API_BASE
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```

- [ ] **Step 4: Replace `docker-compose.yml`**

```yaml
services:
  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    environment:
      GEMINI_API_KEY: ${GEMINI_API_KEY}
      GEMINI_MODEL: ${GEMINI_MODEL:-gemini-2.5-flash}
      DATA_DIR: /app/data
    volumes:
      - backend_data:/app/data
    ports:
      - "3001:3001"

  frontend:
    build:
      context: ./frontend
      dockerfile: Dockerfile
      args:
        VITE_API_BASE: http://localhost:3001
    ports:
      - "3000:80"
    depends_on:
      - backend

volumes:
  backend_data:
```

- [ ] **Step 5: Update root `.env.example`**

```
# Copy to .env and fill in your Gemini API key.
# That is the only secret required — everything else is handled by docker-compose.

GEMINI_API_KEY=AIza...

# Optional: override the default Gemini model
# GEMINI_MODEL=gemini-2.5-flash
```

- [ ] **Step 6: Verify Docker build succeeds**

```bash
cd /Users/kp/Projects/StudyOS
docker compose build
```

Expected: both `backend` and `frontend` images build without errors.

- [ ] **Step 7: Commit**

```bash
cd /Users/kp/Projects/StudyOS
git add backend/Dockerfile frontend/Dockerfile frontend/nginx.conf docker-compose.yml .env.example
git commit -m "feat: add Node.js + Vite Docker setup, fix docker-compose"
```

---

## Task 7: Full test suite + docker smoke test

- [ ] **Step 1: Run the full backend test suite**

```bash
cd /Users/kp/Projects/StudyOS/backend && npm test
```

Expected: all test suites PASS with 0 failures. Fix any failures before continuing.

- [ ] **Step 2: Start the app with Docker and verify it loads**

```bash
cd /Users/kp/Projects/StudyOS
# Ensure .env exists with your API key
cp .env.example .env  # then edit GEMINI_API_KEY in .env
docker compose up --build
```

Open `http://localhost:3000` in a browser. Expected: StudyOS app loads, nav bar shows "StudyOS".

- [ ] **Step 3: User flow test — upload a syllabus**

In the browser:
1. On the "Add a Course" screen, enter a course name (e.g. "Data Structures")
2. Switch to "Paste text" mode and paste a short mock syllabus:
   ```
   CS 101 — Data Structures
   Module 1: Arrays — dynamic arrays, sorting (Quiz: 2025-09-15)
   Module 2: Linked Lists — singly linked, doubly linked (Midterm: 2025-10-10)
   Module 3: Trees — binary trees, BST, AVL (Final: 2025-12-05)
   ```
3. Click "Parse Syllabus"

Expected: ConceptReview screen appears with 3 modules and concepts listed.

- [ ] **Step 4: User flow test — confirm and setup chat**

1. On the ConceptReview screen, click "Confirm & Save"
2. The SetupChat screen appears. Reply to the bot and complete the setup:
   - Available days: Monday, Wednesday, Friday
   - Daily hours: 2
   - Study mode: on-pace
3. Click "Generate Schedule"

Expected: ScheduleView appears showing today's tasks (or "No study tasks scheduled" if today has no tasks).

- [ ] **Step 5: User flow test — reschedule modal**

1. On the ScheduleView, click the "Reschedule" button
2. The modal opens with a greeting from the assistant
3. Type: "I missed Monday and Wednesday this week"
4. The assistant confirms and proposes a reschedule
5. On next message confirming, the diff summary appears

Expected: Modal shows chat thread, diff card appears with "Schedule updated — N tasks scheduled from X to Y."

- [ ] **Step 6: Verify "Mark Done" works**

1. Navigate to a day with tasks
2. Click "Done" on a task

Expected: Task shows checkmark, progress counter updates.

- [ ] **Step 7: Stop containers and verify data persists**

```bash
docker compose down
docker compose up
```

Open `http://localhost:3000`. Expected: Schedule view is still accessible (data persisted in `backend_data` volume).

- [ ] **Step 8: Final commit**

```bash
cd /Users/kp/Projects/StudyOS
git add -A
git status  # should be clean or only untracked files
git commit -m "chore: verify docker + user flows complete" --allow-empty
```
