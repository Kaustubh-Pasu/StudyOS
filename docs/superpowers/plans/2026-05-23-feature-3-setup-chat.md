# Feature 3: Setup Conversation & Preference Storage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a chatbot-driven setup flow that collects study preferences (available days, daily hours, per-course study mode) via Gemini, writes them to `preferences.json`, and exposes a minimal nav bar with a "Revisit Setup" entry point.

**Architecture:** A stateless `POST /chat` endpoint receives the full message history from the client on each request, calls a new `chatSetup` Gemini function, and writes `preferences.json` when setup is complete. The frontend's `SetupChat` component auto-opens after concept review, maintains message state locally, and shows a completion summary with a "Generate Schedule" stub button. A persistent `Nav` header reveals "Revisit Setup" once preferences exist.

**Tech Stack:** Node.js/Express, `@google/generative-ai` (startChat API), Jest/Supertest (backend), React/Vite (frontend)

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `backend/src/routes/chat.js` | Create | `POST /chat` — calls chatSetup, reads/writes preferences.json |
| `backend/src/routes/preferences.js` | Create | `GET /preferences` — reads preferences.json or 404 |
| `backend/src/routes/schedule.js` | Create | `POST /schedule/generate` — stub, returns 501 |
| `backend/src/services/gemini.js` | Modify | Add `chatSetup`, `chatSetupSystemPrompt`, `validateChatResponse` |
| `backend/src/index.js` | Modify | Mount three new routers |
| `backend/src/__tests__/chat.test.js` | Create | All backend tests for Feature 3 |
| `backend/src/__tests__/gemini.test.js` | Modify | Add `chatSetup` tests; update mock to support `startChat` |
| `frontend/src/components/Nav.jsx` | Create | Sticky header: app name + conditional "Revisit Setup" button |
| `frontend/src/components/SetupChat.jsx` | Create | Chatbot UI: message thread, input, completion card |
| `frontend/src/App.jsx` | Modify | Add `chat` view, `setupDone`/`revisiting` state, nav wiring |
| `frontend/src/index.css` | Modify | Nav, chat bubble, chat form, prefs summary styles |

---

### Task 1: Create route stubs, test file, and mount in index.js

**Files:**
- Create: `backend/src/routes/chat.js`
- Create: `backend/src/routes/preferences.js`
- Create: `backend/src/routes/schedule.js`
- Create: `backend/src/__tests__/chat.test.js`
- Modify: `backend/src/index.js`

- [ ] **Step 1: Create `backend/src/routes/chat.js` (stub)**

```javascript
const express = require('express');
const router = express.Router();

router.post('/', async (req, res) => {
  res.status(500).json({ error: 'Not implemented' });
});

module.exports = router;
```

- [ ] **Step 2: Create `backend/src/routes/preferences.js` (stub)**

```javascript
const express = require('express');
const router = express.Router();

router.get('/', (req, res) => {
  res.status(500).json({ error: 'Not implemented' });
});

module.exports = router;
```

- [ ] **Step 3: Create `backend/src/routes/schedule.js`**

```javascript
const express = require('express');
const router = express.Router();

router.post('/generate', (req, res) => {
  res.status(501).json({ error: 'Not implemented' });
});

module.exports = router;
```

- [ ] **Step 4: Mount the new routers in `backend/src/index.js`**

Replace the entire file:
```javascript
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const uploadRouter = require('./routes/upload');
const chatRouter = require('./routes/chat');
const prefsRouter = require('./routes/preferences');
const scheduleRouter = require('./routes/schedule');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({ origin: 'http://localhost:5173' }));
app.use(express.json());
app.use('/upload', uploadRouter);
app.use('/chat', chatRouter);
app.use('/preferences', prefsRouter);
app.use('/schedule', scheduleRouter);

app.listen(PORT, () => {
  console.log(`StudyOS backend running on http://localhost:${PORT}`);
});
```

- [ ] **Step 5: Create `backend/src/__tests__/chat.test.js` with all failing tests**

```javascript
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
  it('returns 501', async () => {
    const res = await request(app).post('/schedule/generate');
    expect(res.status).toBe(501);
  });
});
```

- [ ] **Step 6: Run tests to confirm they fail for the right reasons**

Run from `backend/`:
```bash
npm test -- --testPathPattern=chat.test
```

Expected: FAIL — POST /chat returns 500 (stub), GET /preferences returns 500 (stub). POST /schedule/generate should already PASS (it returns 501). The chatSetup mock import should work since Jest auto-mocks it.

---

### Task 2: Add `chatSetup` to gemini.js

**Files:**
- Modify: `backend/src/__tests__/gemini.test.js`
- Modify: `backend/src/services/gemini.js`

- [ ] **Step 1: Update `backend/src/__tests__/gemini.test.js` to support `startChat` mock and add chatSetup tests**

Replace the entire file:
```javascript
jest.mock('@google/generative-ai');

const mockGenerateContent = jest.fn();
const mockSendMessage = jest.fn();
const mockStartChat = jest.fn(() => ({ sendMessage: mockSendMessage }));

const { GoogleGenerativeAI } = require('@google/generative-ai');
GoogleGenerativeAI.mockImplementation(() => ({
  getGenerativeModel: () => ({
    generateContent: mockGenerateContent,
    startChat: mockStartChat,
  }),
}));

const { parseModuleSupplement, chatSetup } = require('../services/gemini');

beforeEach(() => {
  mockGenerateContent.mockReset();
  mockSendMessage.mockReset();
  mockStartChat.mockReset();
  mockStartChat.mockImplementation(() => ({ sendMessage: mockSendMessage }));
});

describe('parseModuleSupplement', () => {
  it('returns parsed concepts for the given module names', async () => {
    const moduleNames = ['Module A'];
    const expected = {
      modules: [
        {
          name: 'Module A',
          concepts: [{ name: 'Concept 1', difficulty: 3 }],
          assessmentDates: [],
        },
      ],
    };

    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify(expected) },
    });

    const result = await parseModuleSupplement(moduleNames, 'textbook content');

    expect(result.modules).toHaveLength(1);
    expect(result.modules[0].name).toBe('Module A');
    expect(result.modules[0].concepts[0].name).toBe('Concept 1');
    expect(result.modules[0].assessmentDates).toEqual([]);
  });

  it('includes module names in the prompt sent to Gemini', async () => {
    const moduleNames = ['Intro to Graphs', 'Hashing'];
    const response = {
      modules: [
        { name: 'Intro to Graphs', concepts: [{ name: 'BFS', difficulty: 4 }], assessmentDates: [] },
        { name: 'Hashing', concepts: [{ name: 'Hash functions', difficulty: 3 }], assessmentDates: [] },
      ],
    };

    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify(response) },
    });

    await parseModuleSupplement(moduleNames, 'textbook');

    const promptText = mockGenerateContent.mock.calls[0][0];
    expect(promptText).toContain('Intro to Graphs');
    expect(promptText).toContain('Hashing');
  });

  it('retries when first response is not valid JSON', async () => {
    const moduleNames = ['Module A'];
    const valid = {
      modules: [
        { name: 'Module A', concepts: [{ name: 'C1', difficulty: 2 }], assessmentDates: [] },
      ],
    };

    mockGenerateContent
      .mockResolvedValueOnce({ response: { text: () => 'not valid json at all' } })
      .mockResolvedValueOnce({ response: { text: () => JSON.stringify(valid) } });

    const result = await parseModuleSupplement(moduleNames, 'content');

    expect(result.modules[0].name).toBe('Module A');
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
  });

  it('normalises out-of-range difficulty values', async () => {
    const moduleNames = ['Module A'];
    const raw = {
      modules: [
        {
          name: 'Module A',
          concepts: [{ name: 'C1', difficulty: 99 }],
          assessmentDates: [],
        },
      ],
    };

    mockGenerateContent.mockResolvedValueOnce({
      response: { text: () => JSON.stringify(raw) },
    });

    const result = await parseModuleSupplement(moduleNames, 'content');
    expect(result.modules[0].concepts[0].difficulty).toBe(5);
  });
});

describe('chatSetup', () => {
  it('returns message and null preferences mid-conversation', async () => {
    mockSendMessage.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ message: 'Which days?', preferences: null }) },
    });

    const result = await chatSetup(
      [{ role: 'user', content: 'Hello' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.message).toBe('Which days?');
    expect(result.preferences).toBeNull();
  });

  it('returns preferences object when setup is complete', async () => {
    const prefs = { availableDays: ['Monday'], dailyHours: 2, courseModes: { cs101: 'ahead' } };
    mockSendMessage.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ message: 'All done!', preferences: prefs }) },
    });

    const result = await chatSetup(
      [{ role: 'user', content: 'Yes, that works.' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.preferences.availableDays).toEqual(['Monday']);
    expect(result.preferences.courseModes.cs101).toBe('ahead');
  });

  it('passes prior messages as history and last message via sendMessage', async () => {
    mockSendMessage.mockResolvedValueOnce({
      response: { text: () => JSON.stringify({ message: 'Reply', preferences: null }) },
    });

    const messages = [
      { role: 'user', content: 'Hello' },
      { role: 'model', content: 'Hi there' },
      { role: 'user', content: 'Next question' },
    ];

    await chatSetup(messages, { id: 'cs101', name: 'CS 101' }, null);

    expect(mockStartChat).toHaveBeenCalledWith({
      history: [
        { role: 'user', parts: [{ text: 'Hello' }] },
        { role: 'model', parts: [{ text: 'Hi there' }] },
      ],
    });
    expect(mockSendMessage).toHaveBeenCalledWith('Next question');
  });

  it('retries when first response is not valid JSON', async () => {
    mockSendMessage
      .mockResolvedValueOnce({ response: { text: () => 'not json' } })
      .mockResolvedValueOnce({
        response: { text: () => JSON.stringify({ message: 'Retry!', preferences: null }) },
      });

    const result = await chatSetup(
      [{ role: 'user', content: 'Hello' }],
      { id: 'cs101', name: 'CS 101' },
      null
    );

    expect(result.message).toBe('Retry!');
    expect(mockSendMessage).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Run gemini tests to confirm chatSetup tests fail**

```bash
npm test -- --testPathPattern=gemini.test
```

Expected: `parseModuleSupplement` tests still PASS. `chatSetup` tests FAIL — `chatSetup is not a function`.

- [ ] **Step 3: Add `chatSetup`, `chatSetupSystemPrompt`, and `validateChatResponse` to `backend/src/services/gemini.js`**

Add these three functions before `module.exports`:

```javascript
function chatSetupSystemPrompt(course, existingPrefs) {
  const courseInfo = course
    ? `The course being set up is: "${course.name}" (ID: ${course.id}).`
    : 'The user is revisiting to update their existing preferences. No specific new course is being added.';

  const prefsInfo = existingPrefs
    ? `Existing preferences on file: ${JSON.stringify(existingPrefs)}. Open by summarising the current settings and asking what the user would like to change.`
    : 'No preferences have been set yet. Start by greeting the user and asking which days of the week they are available to study.';

  return `You are a study setup assistant for StudyOS, helping a student configure their study schedule.

${courseInfo}

${prefsInfo}

Your goal is to collect the following through natural conversation, one question at a time:
1. availableDays — which days of the week they can study (e.g. ["Monday", "Wednesday", "Friday"])
2. dailyHours — how many hours per day they plan to study (a positive number)
${course ? `3. studyMode for "${course.name}" — either "on-pace" (match the class schedule) or "ahead" (complete modules before class covers them)` : '3. Any updates to existing settings the user wants to make'}

Keep preferences null until ALL required inputs are confirmed.

CRITICAL: You MUST always respond with ONLY valid JSON — no markdown, no code fences, no text outside the JSON:
{"message": "your conversational reply here", "preferences": null}

When you have collected and confirmed all required information, respond with:
{"message": "summary of what was set up", "preferences": {"availableDays": [...], "dailyHours": <number>, "courseModes": {"<courseId>": "<on-pace|ahead>"}}}`;
}

function validateChatResponse(data) {
  if (typeof data.message !== 'string') throw new Error('Response missing message string');
  if (data.preferences !== null && typeof data.preferences !== 'object') {
    throw new Error('preferences must be null or an object');
  }
  if (data.preferences) {
    if (!Array.isArray(data.preferences.availableDays)) {
      throw new Error('preferences.availableDays must be an array');
    }
    if (typeof data.preferences.dailyHours !== 'number') {
      throw new Error('preferences.dailyHours must be a number');
    }
    if (typeof data.preferences.courseModes !== 'object' || data.preferences.courseModes === null) {
      throw new Error('preferences.courseModes must be an object');
    }
  }
}

async function chatSetup(messages, course, existingPrefs) {
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    systemInstruction: chatSetupSystemPrompt(course, existingPrefs),
  });

  const history = messages.slice(0, -1).map((m) => ({
    role: m.role,
    parts: [{ text: m.content }],
  }));
  const lastContent = messages[messages.length - 1].content;

  const first = await model.startChat({ history }).sendMessage(lastContent);
  try {
    const data = extractJSON(first.response.text());
    validateChatResponse(data);
    return data;
  } catch (err) {
    console.warn('First chat parse failed:', err.message, '— retrying');
  }

  const retryContent = `${lastContent}\n\nIMPORTANT: Respond ONLY with raw JSON matching exactly one of these shapes:\n{"message":"your reply","preferences":null}\n{"message":"summary","preferences":{"availableDays":[...],"dailyHours":2,"courseModes":{"id":"on-pace"}}}`;
  const retry = await model.startChat({ history }).sendMessage(retryContent);
  const data = extractJSON(retry.response.text());
  validateChatResponse(data);
  return data;
}
```

- [ ] **Step 4: Update `module.exports` in `backend/src/services/gemini.js`**

Replace the last line:
```javascript
module.exports = { parseSyllabus, parseModuleSupplement, chatSetup };
```

- [ ] **Step 5: Run gemini tests and confirm all pass**

```bash
npm test -- --testPathPattern=gemini.test
```

Expected:
```
PASS src/__tests__/gemini.test.js
  parseModuleSupplement
    ✓ returns parsed concepts for the given module names
    ✓ includes module names in the prompt sent to Gemini
    ✓ retries when first response is not valid JSON
    ✓ normalises out-of-range difficulty values
  chatSetup
    ✓ returns message and null preferences mid-conversation
    ✓ returns preferences object when setup is complete
    ✓ passes prior messages as history and last message via sendMessage
    ✓ retries when first response is not valid JSON
```

- [ ] **Step 6: Commit**

```bash
git add backend/src/services/gemini.js backend/src/__tests__/gemini.test.js
git commit -m "feat: add chatSetup to gemini service"
```

---

### Task 3: Implement `POST /chat`

**Files:**
- Modify: `backend/src/routes/chat.js`

- [ ] **Step 1: Run only the POST /chat tests to confirm current failures**

```bash
npm test -- --testPathPattern=chat.test --verbose 2>&1 | grep -A2 'POST /chat'
```

Expected: all POST /chat tests FAIL (route returns 500).

- [ ] **Step 2: Replace `backend/src/routes/chat.js` with the full implementation**

```javascript
const express = require('express');
const fs = require('fs');
const path = require('path');
const { chatSetup } = require('../services/gemini');

const router = express.Router();

function prefsFilePath() {
  const base = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, 'preferences.json');
}

router.post('/', async (req, res) => {
  try {
    const { messages, course } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages must be a non-empty array.' });
    }

    let existingPrefs = null;
    const prefsPath = prefsFilePath();
    if (fs.existsSync(prefsPath)) {
      existingPrefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    }

    const result = await chatSetup(messages, course || null, existingPrefs);

    if (result.preferences) {
      if (existingPrefs?.courseModes) {
        result.preferences.courseModes = {
          ...existingPrefs.courseModes,
          ...result.preferences.courseModes,
        };
      }
      fs.writeFileSync(prefsPath, JSON.stringify(result.preferences, null, 2));
    }

    res.json(result);
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: err.message || 'Chat failed.' });
  }
});

module.exports = router;
```

- [ ] **Step 3: Run the POST /chat tests and confirm they pass**

```bash
npm test -- --testPathPattern=chat.test --verbose 2>&1 | grep -E '(PASS|FAIL|✓|✗|POST /chat)'
```

Expected: all four `POST /chat` tests pass.

---

### Task 4: Implement `GET /preferences`, verify `POST /schedule/generate`, commit

**Files:**
- Modify: `backend/src/routes/preferences.js`

- [ ] **Step 1: Replace `backend/src/routes/preferences.js` with the full implementation**

```javascript
const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

function prefsFilePath() {
  const base = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  return path.join(base, 'preferences.json');
}

router.get('/', (req, res) => {
  try {
    const prefsPath = prefsFilePath();
    if (!fs.existsSync(prefsPath)) {
      return res.status(404).json({ error: 'No preferences found.' });
    }
    const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    res.json(prefs);
  } catch (err) {
    console.error('Preferences error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
```

- [ ] **Step 2: Run the full chat test suite and confirm all tests pass**

```bash
npm test -- --testPathPattern=chat.test
```

Expected:
```
PASS src/__tests__/chat.test.js
  POST /chat
    ✓ returns message and null preferences mid-conversation
    ✓ writes preferences.json and returns preferences on completion
    ✓ merges courseModes with existing preferences on completion
    ✓ returns 400 when messages is missing or empty
  GET /preferences
    ✓ returns 404 when preferences.json does not exist
    ✓ returns preferences when file exists
  POST /schedule/generate
    ✓ returns 501
```

- [ ] **Step 3: Run the full test suite to confirm nothing is broken**

```bash
npm test
```

Expected:
```
PASS src/__tests__/gemini.test.js
PASS src/__tests__/upload.test.js
PASS src/__tests__/chat.test.js

Test Suites: 3 passed, 3 total
Tests:       19 passed, 19 total
```

- [ ] **Step 4: Commit all backend work**

```bash
git add backend/src/routes/chat.js backend/src/routes/preferences.js backend/src/routes/schedule.js backend/src/__tests__/chat.test.js backend/src/index.js
git commit -m "feat: add POST /chat, GET /preferences, POST /schedule/generate stub"
```

---

### Task 5: Create `Nav.jsx` and add nav styles

**Files:**
- Create: `frontend/src/components/Nav.jsx`
- Modify: `frontend/src/index.css`

- [ ] **Step 1: Create `frontend/src/components/Nav.jsx`**

```jsx
export default function Nav({ setupDone, onRevisit }) {
  return (
    <header className="nav">
      <div className="nav-inner">
        <span className="nav-brand">StudyOS</span>
        {setupDone && (
          <button className="nav-link" onClick={onRevisit}>
            Revisit Setup
          </button>
        )}
      </div>
    </header>
  );
}
```

- [ ] **Step 2: Add nav styles to `frontend/src/index.css`**

Append to the end of the file:
```css
/* ── Nav ── */
.nav {
  position: sticky;
  top: 0;
  background: #fff;
  border-bottom: 1px solid #e4e4e4;
  z-index: 10;
}

.nav-inner {
  max-width: 700px;
  margin: 0 auto;
  padding: 0.7rem 1.25rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.nav-brand {
  font-weight: 700;
  font-size: 1rem;
  letter-spacing: -0.01em;
}

.nav-link {
  background: none;
  border: 1px solid #ccc;
  border-radius: 6px;
  padding: 0.3rem 0.75rem;
  font-size: 0.875rem;
  font-family: inherit;
  cursor: pointer;
  color: #333;
  transition: border-color 0.12s;
}

.nav-link:hover {
  border-color: #555;
}
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/Nav.jsx frontend/src/index.css
git commit -m "feat: add Nav component with Revisit Setup link"
```

---

### Task 6: Create `SetupChat.jsx` and add chat styles

**Files:**
- Create: `frontend/src/components/SetupChat.jsx`
- Modify: `frontend/src/index.css`

- [ ] **Step 1: Create `frontend/src/components/SetupChat.jsx`**

```jsx
import { useState, useEffect, useRef } from 'react';

export default function SetupChat({ courseData, revisiting, onComplete }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [preferences, setPreferences] = useState(null);
  const [scheduleMsg, setScheduleMsg] = useState(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    const seedContent = revisiting
      ? `I'd like to review and update my existing study preferences${courseData ? ` for ${courseData.name}` : ''}.`
      : `Let's set up my study preferences${courseData ? ` for ${courseData.name}` : ''}.`;

    sendMessages([{ role: 'user', content: seedContent }]).then((data) => {
      if (!data) return;
      setMessages([{ role: 'model', content: data.message }]);
      if (data.preferences) setPreferences(data.preferences);
    });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendMessages(msgs) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: msgs.map(({ role, content }) => ({ role, content })),
          course: courseData ? { id: courseData.courseId, name: courseData.name } : null,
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

    const userMsg = { role: 'user', content: input.trim() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput('');

    const data = await sendMessages(newMessages);
    if (!data) return;

    setMessages((prev) => [...prev, { role: 'model', content: data.message }]);
    if (data.preferences) setPreferences(data.preferences);
  }

  async function handleGenerate() {
    try {
      await fetch('/schedule/generate', { method: 'POST' });
    } catch {}
    setScheduleMsg('Schedule generation coming soon — check back after Feature 4 is built.');
    setTimeout(() => onComplete(), 2000);
  }

  return (
    <div className="screen">
      <h1>Study Setup</h1>
      {courseData && (
        <p className="subtitle">
          Setting up your study plan for <strong>{courseData.name}</strong>.
        </p>
      )}

      <div className="chat-thread">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`chat-bubble ${m.role === 'user' ? 'chat-bubble--user' : 'chat-bubble--bot'}`}
          >
            {m.content}
          </div>
        ))}
        {loading && <div className="chat-bubble chat-bubble--bot chat-bubble--loading">…</div>}
        <div ref={bottomRef} />
      </div>

      {error && <p className="error" style={{ marginTop: '0.75rem' }}>{error}</p>}

      {preferences && (
        <div className="prefs-summary">
          <h2>Setup Complete</h2>
          <ul>
            <li>
              <strong>Study days:</strong> {preferences.availableDays.join(', ')}
            </li>
            <li>
              <strong>Daily hours:</strong> {preferences.dailyHours}
            </li>
            {Object.entries(preferences.courseModes).map(([id, mode]) => {
              const label = courseData?.courseId === id ? courseData.name : id;
              return (
                <li key={id}>
                  <strong>{label}:</strong> {mode}
                </li>
              );
            })}
          </ul>
          {scheduleMsg ? (
            <p className="subtitle" style={{ marginTop: '0.75rem' }}>{scheduleMsg}</p>
          ) : (
            <button className="btn-primary" style={{ marginTop: '1rem' }} onClick={handleGenerate}>
              Generate Schedule
            </button>
          )}
        </div>
      )}

      {!preferences && (
        <form onSubmit={handleSend} className="chat-form">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your reply…"
            disabled={loading}
          />
          <button type="submit" className="btn-primary" disabled={loading || !input.trim()}>
            Send
          </button>
        </form>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Add chat and prefs-summary styles to `frontend/src/index.css`**

Append to the end of the file:
```css
/* ── Chat ── */
.chat-thread {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  margin-bottom: 1rem;
  max-height: 420px;
  overflow-y: auto;
  padding: 0.25rem 0;
}

.chat-bubble {
  max-width: 85%;
  padding: 0.6rem 0.85rem;
  border-radius: 12px;
  font-size: 0.925rem;
  line-height: 1.5;
}

.chat-bubble--user {
  background: #111;
  color: #fff;
  align-self: flex-end;
  border-bottom-right-radius: 3px;
}

.chat-bubble--bot {
  background: #f0f0ed;
  color: #111;
  align-self: flex-start;
  border-bottom-left-radius: 3px;
}

.chat-bubble--loading {
  opacity: 0.5;
}

.chat-form {
  display: flex;
  gap: 0.6rem;
  margin-top: 0.5rem;
}

.chat-form input[type='text'] {
  flex: 1;
}

.chat-form .btn-primary {
  align-self: stretch;
  padding: 0.55rem 1.1rem;
}

/* ── Prefs summary ── */
.prefs-summary {
  background: #fff;
  border: 1px solid #e4e4e4;
  border-radius: 10px;
  padding: 1.1rem;
  margin-top: 1rem;
}

.prefs-summary h2 {
  font-size: 1rem;
  font-weight: 700;
  margin-bottom: 0.6rem;
}

.prefs-summary ul {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  font-size: 0.9rem;
}
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/SetupChat.jsx frontend/src/index.css
git commit -m "feat: add SetupChat component"
```

---

### Task 7: Update `App.jsx`

**Files:**
- Modify: `frontend/src/App.jsx`

- [ ] **Step 1: Replace the entire contents of `frontend/src/App.jsx`**

```jsx
import { useState, useEffect } from 'react';
import CourseCreation from './components/CourseCreation';
import ConceptReview from './components/ConceptReview';
import SupplementUpload from './components/SupplementUpload';
import SetupChat from './components/SetupChat';
import Nav from './components/Nav';

export default function App() {
  const [view, setView] = useState('create');
  const [courseData, setCourseData] = useState(null);
  const [setupDone, setSetupDone] = useState(false);
  const [revisiting, setRevisiting] = useState(false);

  useEffect(() => {
    fetch('/preferences')
      .then((res) => { if (res.ok) setSetupDone(true); })
      .catch(() => {});
  }, []);

  function handleUploadSuccess(data) {
    setCourseData(data);
    setView(data.flaggedModules?.length > 0 ? 'supplement' : 'review');
  }

  function handleSupplementSuccess(data) {
    setCourseData(data);
    setView('review');
  }

  function handleConfirm() {
    setRevisiting(false);
    setView('chat');
  }

  function handleSetupComplete() {
    setSetupDone(true);
    setRevisiting(false);
    setCourseData(null);
    setView('create');
  }

  function handleRevisit() {
    setRevisiting(true);
    setView('chat');
  }

  return (
    <>
      <Nav setupDone={setupDone} onRevisit={handleRevisit} />
      <div className="app">
        {view === 'create' && <CourseCreation onSuccess={handleUploadSuccess} />}
        {view === 'supplement' && courseData && (
          <SupplementUpload courseData={courseData} onSuccess={handleSupplementSuccess} />
        )}
        {view === 'review' && courseData && (
          <ConceptReview courseData={courseData} onConfirm={handleConfirm} />
        )}
        {view === 'chat' && (
          <SetupChat
            courseData={courseData}
            revisiting={revisiting}
            onComplete={handleSetupComplete}
          />
        )}
      </div>
    </>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/App.jsx
git commit -m "feat: wire SetupChat and Nav into App — complete Feature 3"
```

---

### Task 8: End-to-end smoke test

- [ ] **Step 1: Start backend and frontend**

Terminal 1 (from `backend/`):
```bash
npm run dev
```

Terminal 2 (from `frontend/`):
```bash
npm run dev
```

Open `http://localhost:5173`.

- [ ] **Step 2: Verify the nav renders and the full setup flow works**

1. The nav bar should appear at the top. "Revisit Setup" should NOT be visible yet.
2. Upload a syllabus (PDF or paste). Confirm the app routes to ConceptReview as before.
3. Click "Confirm & Save" — the app should now transition to the SetupChat view (not back to course creation).
4. The chat should open with a greeting from the bot asking about your available days.
5. Reply through the conversation: provide study days, hours, and a study mode for the course.
6. When the bot signals setup is complete, the preferences summary card should appear.
7. Click "Generate Schedule" — a "coming soon" message should appear briefly, then the app returns to course creation.
8. The nav bar should now show "Revisit Setup".
9. Click "Revisit Setup" — the chatbot should open and the bot's first message should summarise the current preferences.

- [ ] **Step 3: Run the full backend test suite one final time**

```bash
cd backend && npm test
```

Expected:
```
PASS src/__tests__/gemini.test.js
PASS src/__tests__/upload.test.js
PASS src/__tests__/chat.test.js

Test Suites: 3 passed, 3 total
Tests:       19 passed, 19 total
```
