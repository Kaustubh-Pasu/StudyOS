# Feature 2: Ambiguous Syllabus Handling — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After syllabus parsing, detect modules with zero concepts and offer a dynamic multi-upload flow so the user can provide supplemental material (textbook/notes) iteratively until all gaps are filled.

**Architecture:** The POST `/upload` response gains a `flaggedModules` field (array of module names with 0 concepts). A new `POST /upload/supplement` endpoint accepts one supplemental document per call, calls Gemini scoped to the currently-flagged module names, and merges extracted concepts back into the course JSON. On the frontend, App.jsx routes to a new `SupplementUpload` component when flagged modules exist. The component supports multiple upload rounds: after each submission it re-renders with the updated flagged modules list. When no flagged modules remain it auto-advances to ConceptReview; the user can also manually proceed at any time.

**Tech Stack:** Node.js/Express, `@google/generative-ai`, Jest, Supertest (backend); React/Vite (frontend)

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `backend/src/routes/upload.js` | Modify | Add flagging logic; add `/supplement` endpoint; use `DATA_DIR` env var |
| `backend/src/services/gemini.js` | Modify | Add `parseModuleSupplement` + `validateSupplement` functions |
| `backend/src/__tests__/upload.test.js` | Create | Tests for flagging + supplement endpoint |
| `backend/src/__tests__/gemini.test.js` | Create | Tests for `parseModuleSupplement` |
| `frontend/src/components/SupplementUpload.jsx` | Create | UI for supplemental material upload |
| `frontend/src/App.jsx` | Modify | Route to supplement view when flagged modules exist |

---

### Task 1: Install Jest and configure test infrastructure

**Files:**
- Modify: `backend/package.json`
- Create: `backend/jest.config.js`

- [ ] **Step 1: Install dependencies**

Run from `backend/`:
```bash
npm install --save-dev jest supertest
```

- [ ] **Step 2: Add test script to package.json**

In `backend/package.json`, update `"scripts"`:
```json
{
  "name": "studyos-backend",
  "version": "1.0.0",
  "scripts": {
    "start": "node src/index.js",
    "dev": "nodemon src/index.js",
    "test": "jest --testEnvironment node"
  },
  "dependencies": {
    "@google/generative-ai": "^0.21.0",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "multer": "^1.4.5-lts.1",
    "pdf-parse": "^1.1.1"
  },
  "devDependencies": {
    "jest": "^29.0.0",
    "nodemon": "^3.1.4",
    "supertest": "^7.0.0"
  }
}
```

- [ ] **Step 3: Create jest config to ignore node_modules**

Create `backend/jest.config.js`:
```javascript
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.js'],
  testTimeout: 10000,
};
```

- [ ] **Step 4: Create test directory**

```bash
mkdir -p backend/src/__tests__
```

- [ ] **Step 5: Write a smoke test to verify Jest works**

Create `backend/src/__tests__/smoke.test.js`:
```javascript
test('jest is configured', () => {
  expect(1 + 1).toBe(2);
});
```

- [ ] **Step 6: Run tests and confirm they pass**

Run from `backend/`:
```bash
npm test
```

Expected output:
```
PASS src/__tests__/smoke.test.js
  ✓ jest is configured (Xms)

Tests: 1 passed, 1 total
```

- [ ] **Step 7: Delete the smoke test**

```bash
rm backend/src/__tests__/smoke.test.js
```

- [ ] **Step 8: Commit**

```bash
git add backend/package.json backend/package-lock.json backend/jest.config.js
git commit -m "chore: add jest + supertest for backend testing"
```

---

### Task 2: Add DATA_DIR env var support and flagging to POST /upload

**Files:**
- Create: `backend/src/__tests__/upload.test.js`
- Modify: `backend/src/routes/upload.js`

- [ ] **Step 1: Write failing tests for flagging**

Create `backend/src/__tests__/upload.test.js`:
```javascript
const os = require('os');
const fs = require('fs');
const path = require('path');

// Set DATA_DIR before any module loads (routes use process.env.DATA_DIR at call time)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-test-'));
process.env.DATA_DIR = tmpDir;

jest.mock('../services/gemini');

const request = require('supertest');
const express = require('express');
const { parseSyllabus } = require('../services/gemini');
const uploadRouter = require('../routes/upload');

const app = express();
app.use(express.json());
app.use('/upload', uploadRouter);

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true });
});

describe('POST /upload — flagging', () => {
  it('includes flaggedModules with modules that have zero concepts', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [
        { name: 'Has Concepts', concepts: [{ name: 'C1', difficulty: 3 }], assessmentDates: [] },
        { name: 'Empty Module', concepts: [], assessmentDates: [] },
      ],
    });

    const res = await request(app)
      .post('/upload')
      .field('courseName', 'Test Course')
      .field('syllabusText', 'some syllabus content');

    expect(res.status).toBe(200);
    expect(res.body.flaggedModules).toEqual(['Empty Module']);
  });

  it('returns empty flaggedModules when all modules have concepts', async () => {
    parseSyllabus.mockResolvedValueOnce({
      modules: [
        { name: 'Module A', concepts: [{ name: 'C1', difficulty: 2 }], assessmentDates: [] },
        { name: 'Module B', concepts: [{ name: 'C2', difficulty: 4 }], assessmentDates: [] },
      ],
    });

    const res = await request(app)
      .post('/upload')
      .field('courseName', 'Another Course')
      .field('syllabusText', 'some syllabus content');

    expect(res.status).toBe(200);
    expect(res.body.flaggedModules).toEqual([]);
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

Run from `backend/`:
```bash
npm test -- --testPathPattern=upload.test
```

Expected: FAIL — `flaggedModules` is `undefined`

- [ ] **Step 3: Update courseFilePath to use DATA_DIR env var**

In `backend/src/routes/upload.js`, replace the `courseFilePath` function:
```javascript
function courseFilePath(courseId) {
  const base = process.env.DATA_DIR || path.join(process.cwd(), 'data');
  const dir = path.join(base, 'courses');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${courseId}.json`);
}
```

- [ ] **Step 4: Add flagging logic to POST /upload response**

In `backend/src/routes/upload.js`, update the `POST /` handler. Replace the lines after `const parsed = await parseSyllabus(syllabusText);`:
```javascript
    const parsed = await parseSyllabus(syllabusText);
    const courseId = generateCourseId(courseName);
    const courseData = {
      id: courseId,
      name: courseName,
      createdAt: new Date().toISOString(),
      modules: parsed.modules,
    };

    fs.writeFileSync(courseFilePath(courseId), JSON.stringify(courseData, null, 2));

    const flaggedModules = courseData.modules
      .filter((mod) => mod.concepts.length === 0)
      .map((mod) => mod.name);

    res.json({ courseId, ...courseData, flaggedModules });
```

- [ ] **Step 5: Run tests and confirm they pass**

```bash
npm test -- --testPathPattern=upload.test
```

Expected:
```
PASS src/__tests__/upload.test.js
  POST /upload — flagging
    ✓ includes flaggedModules with modules that have zero concepts
    ✓ returns empty flaggedModules when all modules have concepts
```

- [ ] **Step 6: Commit**

```bash
git add backend/src/routes/upload.js backend/src/__tests__/upload.test.js
git commit -m "feat: flag zero-concept modules in POST /upload response"
```

---

### Task 3: Add parseModuleSupplement to gemini.js

**Files:**
- Create: `backend/src/__tests__/gemini.test.js`
- Modify: `backend/src/services/gemini.js`

- [ ] **Step 1: Write failing tests for parseModuleSupplement**

Create `backend/src/__tests__/gemini.test.js`:
```javascript
jest.mock('@google/generative-ai');

const { GoogleGenerativeAI } = require('@google/generative-ai');
const { parseModuleSupplement } = require('../services/gemini');

let mockGenerateContent;

beforeEach(() => {
  mockGenerateContent = jest.fn();
  GoogleGenerativeAI.mockImplementation(() => ({
    getGenerativeModel: () => ({ generateContent: mockGenerateContent }),
  }));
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
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
npm test -- --testPathPattern=gemini.test
```

Expected: FAIL — `parseModuleSupplement is not a function`

- [ ] **Step 3: Add parseModuleSupplement and validateSupplement to gemini.js**

In `backend/src/services/gemini.js`, add these functions before `module.exports`:
```javascript
function supplementPrompt(moduleNames, text) {
  return `You are a study material parser. Extract concepts for the following modules from the material below. Return ONLY valid JSON matching this exact schema. Do not include markdown, code blocks, or any explanation — return the raw JSON object only.

Schema:
${SCHEMA}

Rules:
- Include ONLY the modules listed in the target list below, by their exact names
- difficulty must be an integer from 1 to 5
- assessmentDates must be an empty array
- If no concepts are found for a module, include it with an empty concepts array

Target modules:
${moduleNames.map((n, i) => `${i + 1}. ${n}`).join('\n')}

Material:
${text}`;
}

function validateSupplement(data) {
  if (!data || !Array.isArray(data.modules)) {
    throw new Error('Supplement response missing modules array');
  }
  for (const mod of data.modules) {
    if (typeof mod.name !== 'string') throw new Error('Module missing name');
    if (!Array.isArray(mod.concepts)) mod.concepts = [];
    for (const c of mod.concepts) {
      if (typeof c.name !== 'string') throw new Error('Concept missing name');
      const d = Number(c.difficulty);
      if (!Number.isInteger(d) || d < 1 || d > 5) {
        c.difficulty = Math.min(5, Math.max(1, Math.round(d) || 3));
      } else {
        c.difficulty = d;
      }
    }
    if (!Array.isArray(mod.assessmentDates)) mod.assessmentDates = [];
  }
}

async function parseModuleSupplement(moduleNames, supplementText) {
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  });

  const first = await model.generateContent(supplementPrompt(moduleNames, supplementText));
  try {
    const data = extractJSON(first.response.text());
    validateSupplement(data);
    return data;
  } catch (err) {
    console.warn('First supplement parse failed:', err.message, '— retrying');
  }

  const retryText = `RETURN ONLY RAW JSON. No markdown. No \`\`\`json. No explanation.

Required schema: {"modules":[{"name":"string","concepts":[{"name":"string","difficulty":1}],"assessmentDates":[]}]}

Target modules: ${moduleNames.join(', ')}

Material:
${supplementText}`;

  const retry = await model.generateContent(retryText);
  const data = extractJSON(retry.response.text());
  validateSupplement(data);
  return data;
}
```

- [ ] **Step 4: Export parseModuleSupplement**

In `backend/src/services/gemini.js`, update the last line:
```javascript
module.exports = { parseSyllabus, parseModuleSupplement };
```

- [ ] **Step 5: Run tests and confirm they pass**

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
```

- [ ] **Step 6: Commit**

```bash
git add backend/src/services/gemini.js backend/src/__tests__/gemini.test.js
git commit -m "feat: add parseModuleSupplement to gemini service"
```

---

### Task 4: Add POST /upload/supplement endpoint

**Files:**
- Modify: `backend/src/__tests__/upload.test.js`
- Modify: `backend/src/routes/upload.js`

- [ ] **Step 1: Write failing tests for the supplement endpoint**

Append to `backend/src/__tests__/upload.test.js` (add after the existing `describe` block):
```javascript
const { parseModuleSupplement } = require('../services/gemini');

describe('POST /upload/supplement', () => {
  const courseId = 'supplement-test';
  const flaggedModule = 'Empty Module';

  beforeEach(() => {
    const dir = path.join(tmpDir, 'courses');
    fs.mkdirSync(dir, { recursive: true });
    const courseData = {
      id: courseId,
      name: 'Supplement Test Course',
      createdAt: '2026-01-01T00:00:00.000Z',
      modules: [
        {
          name: 'Full Module',
          concepts: [{ name: 'Existing Concept', difficulty: 3 }],
          assessmentDates: [],
        },
        {
          name: flaggedModule,
          concepts: [],
          assessmentDates: [],
        },
      ],
    };
    fs.writeFileSync(
      path.join(dir, `${courseId}.json`),
      JSON.stringify(courseData, null, 2)
    );
  });

  it('merges supplement concepts into the flagged module and returns updated course', async () => {
    parseModuleSupplement.mockResolvedValueOnce({
      modules: [
        {
          name: flaggedModule,
          concepts: [{ name: 'New Concept', difficulty: 2 }],
          assessmentDates: [],
        },
      ],
    });

    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('moduleNames', JSON.stringify([flaggedModule]))
      .field('syllabusText', 'Textbook content about the empty module');

    expect(res.status).toBe(200);
    const supplemented = res.body.modules.find((m) => m.name === flaggedModule);
    expect(supplemented.concepts).toEqual([{ name: 'New Concept', difficulty: 2 }]);
    expect(res.body.flaggedModules).toEqual([]);
  });

  it('does not overwrite a module that already has concepts', async () => {
    parseModuleSupplement.mockResolvedValueOnce({
      modules: [
        {
          name: 'Full Module',
          concepts: [{ name: 'Overwrite Attempt', difficulty: 1 }],
          assessmentDates: [],
        },
      ],
    });

    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('moduleNames', JSON.stringify(['Full Module']))
      .field('syllabusText', 'some content');

    // Full Module already has concepts — supplement should not overwrite it
    // (supplement is only called for flagged modules, but even if called, 
    //  only empty modules get replaced)
    expect(res.status).toBe(200);
    const fullMod = res.body.modules.find((m) => m.name === 'Full Module');
    expect(fullMod.concepts[0].name).toBe('Existing Concept');
  });

  it('returns 404 when course does not exist', async () => {
    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', 'nonexistent-course')
      .field('moduleNames', JSON.stringify([flaggedModule]))
      .field('syllabusText', 'some content');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Course not found.');
  });

  it('returns 400 when no content is provided', async () => {
    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('moduleNames', JSON.stringify([flaggedModule]));

    expect(res.status).toBe(400);
  });

  it('returns 400 when moduleNames is missing', async () => {
    const res = await request(app)
      .post('/upload/supplement')
      .field('courseId', courseId)
      .field('syllabusText', 'some content');

    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
npm test -- --testPathPattern=upload.test
```

Expected: FAIL — `POST /upload/supplement: 404` (route not found)

- [ ] **Step 3: Add the supplement endpoint to upload.js**

In `backend/src/routes/upload.js`, add this import at the top (after existing requires):
```javascript
const { parseSyllabus, parseModuleSupplement } = require('../services/gemini');
```

Then add this route after the `PATCH /upload/confirm/:courseId` handler (before `module.exports`):
```javascript
// POST /upload/supplement — parse supplemental material for flagged modules, merge back
router.post('/supplement', upload.single('syllabus'), async (req, res) => {
  try {
    const { courseId, moduleNames: moduleNamesRaw } = req.body;

    if (!courseId) {
      return res.status(400).json({ error: 'courseId is required.' });
    }

    let moduleNames;
    try {
      moduleNames = JSON.parse(moduleNamesRaw);
    } catch {
      return res.status(400).json({ error: 'moduleNames must be a JSON array.' });
    }

    if (!Array.isArray(moduleNames) || moduleNames.length === 0) {
      return res.status(400).json({ error: 'moduleNames must be a non-empty array.' });
    }

    let supplementText = '';
    if (req.file) {
      const pdf = await pdfParse(req.file.buffer);
      supplementText = pdf.text;
    } else if (req.body.syllabusText) {
      supplementText = req.body.syllabusText;
    } else {
      return res.status(400).json({ error: 'Provide a PDF file or pasted text.' });
    }

    if (!supplementText.trim()) {
      return res.status(400).json({ error: 'Supplemental material appears to be empty.' });
    }

    const filePath = courseFilePath(courseId);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    const courseData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const supplementResult = await parseModuleSupplement(moduleNames, supplementText);

    // Index supplement results by module name
    const supplementByName = {};
    for (const mod of supplementResult.modules) {
      supplementByName[mod.name] = mod;
    }

    // Only replace concepts for modules that currently have zero concepts
    courseData.modules = courseData.modules.map((mod) => {
      const sup = supplementByName[mod.name];
      if (sup && mod.concepts.length === 0 && sup.concepts.length > 0) {
        return { ...mod, concepts: sup.concepts };
      }
      return mod;
    });

    fs.writeFileSync(filePath, JSON.stringify(courseData, null, 2));

    const flaggedModules = courseData.modules
      .filter((mod) => mod.concepts.length === 0)
      .map((mod) => mod.name);

    res.json({ courseId, ...courseData, flaggedModules });
  } catch (err) {
    console.error('Supplement error:', err);
    res.status(500).json({ error: err.message || 'Failed to process supplement.' });
  }
});
```

- [ ] **Step 4: Run all backend tests and confirm they all pass**

```bash
npm test
```

Expected:
```
PASS src/__tests__/gemini.test.js
PASS src/__tests__/upload.test.js

Test Suites: 2 passed, 2 total
Tests:       9 passed, 9 total
```

- [ ] **Step 5: Commit**

```bash
git add backend/src/routes/upload.js backend/src/__tests__/upload.test.js
git commit -m "feat: add POST /upload/supplement endpoint"
```

---

### Task 5: Create SupplementUpload frontend component

**Files:**
- Create: `frontend/src/components/SupplementUpload.jsx`

- [ ] **Step 1: Create the component**

The component supports multiple upload rounds. After each submission it updates its own `current` state (the latest course data). When no flagged modules remain it auto-advances; "Proceed to Review" is always available so the user can move on at any point.

Create `frontend/src/components/SupplementUpload.jsx`:
```jsx
import { useState } from 'react';

export default function SupplementUpload({ courseData: initialData, onSuccess }) {
  const [current, setCurrent] = useState(initialData);
  const [mode, setMode] = useState('pdf');
  const [file, setFile] = useState(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const flaggedModules = current.flaggedModules || [];

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (mode === 'pdf' && !file) return setError('Please select a PDF file.');
    if (mode === 'text' && !text.trim()) return setError('Please paste the material text.');

    setLoading(true);
    try {
      const body = new FormData();
      body.append('courseId', current.courseId);
      body.append('moduleNames', JSON.stringify(flaggedModules));
      if (mode === 'pdf') {
        body.append('syllabus', file);
      } else {
        body.append('syllabusText', text);
      }

      const res = await fetch('/upload/supplement', { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Supplement upload failed.');

      // Reset the file/text inputs for another round
      setFile(null);
      setText('');

      if (data.flaggedModules?.length === 0) {
        // All modules resolved — advance automatically
        onSuccess(data);
      } else {
        // Modules still flagged — update state so the user can upload more
        setCurrent(data);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="screen">
      <h1>{current.name}</h1>
      <p className="subtitle">
        The following modules had no concepts extracted from the syllabus:
      </p>

      <ul className="flagged-list">
        {flaggedModules.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ul>

      <p className="subtitle">
        Upload a textbook or outside material and we'll extract the missing
        concepts. You can upload multiple documents — submit one at a time.
      </p>

      <form onSubmit={handleSubmit}>
        <div className="toggle" style={{ marginBottom: '0.6rem' }}>
          <button
            type="button"
            className={mode === 'pdf' ? 'active' : ''}
            onClick={() => setMode('pdf')}
          >
            Upload PDF
          </button>
          <button
            type="button"
            className={mode === 'text' ? 'active' : ''}
            onClick={() => setMode('text')}
          >
            Paste text
          </button>
        </div>

        {mode === 'pdf' ? (
          <input
            key={file ? 'has-file' : 'empty'}
            type="file"
            accept=".pdf"
            onChange={(e) => setFile(e.target.files[0] ?? null)}
          />
        ) : (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste textbook content or notes here…"
          />
        )}

        {error && <p className="error">{error}</p>}

        <div className="confirm-row">
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Processing…' : 'Extract Concepts'}
          </button>
          <button
            type="button"
            style={{ marginLeft: '0.75rem' }}
            onClick={() => onSuccess(current)}
            disabled={loading}
          >
            Proceed to Review
          </button>
        </div>
      </form>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/components/SupplementUpload.jsx
git commit -m "feat: add SupplementUpload component"
```

---

### Task 6: Update App.jsx to route to supplement view

**Files:**
- Modify: `frontend/src/App.jsx`

- [ ] **Step 1: Update App.jsx**

Replace the entire contents of `frontend/src/App.jsx`:
```jsx
import { useState } from 'react';
import CourseCreation from './components/CourseCreation';
import ConceptReview from './components/ConceptReview';
import SupplementUpload from './components/SupplementUpload';

export default function App() {
  const [view, setView] = useState('create');
  const [courseData, setCourseData] = useState(null);

  function handleUploadSuccess(data) {
    setCourseData(data);
    setView(data.flaggedModules?.length > 0 ? 'supplement' : 'review');
  }

  function handleSupplementSuccess(data) {
    setCourseData(data);
    setView('review');
  }

  function handleConfirm() {
    setView('create');
    setCourseData(null);
  }

  return (
    <div className="app">
      {view === 'create' && <CourseCreation onSuccess={handleUploadSuccess} />}
      {view === 'supplement' && courseData && (
        <SupplementUpload courseData={courseData} onSuccess={handleSupplementSuccess} />
      )}
      {view === 'review' && courseData && (
        <ConceptReview courseData={courseData} onConfirm={handleConfirm} />
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/App.jsx
git commit -m "feat: route to supplement view when flagged modules exist"
```

---

### Task 7: End-to-end smoke test

- [ ] **Step 1: Start backend and frontend**

Terminal 1 (from `backend/`):
```bash
npm run dev
```

Terminal 2 (from `frontend/`):
```bash
npm run dev
```

- [ ] **Step 2: Verify the happy path (no flagged modules)**

1. Open `http://localhost:5173`
2. Upload a real syllabus PDF or paste syllabus text
3. Confirm the app goes directly to ConceptReview (no supplement screen)
4. Confirm concepts are displayed

- [ ] **Step 3: Verify the supplement path**

To manually test the supplement flow without a real sparse syllabus, temporarily set the `parseSyllabus` mock — or use a minimal pasted syllabus that produces an empty module:

Paste this as syllabus text:
```
Course: Test
Module 1: Introduction
Module 2: Advanced Topics
```

If Gemini returns Module 2 with no concepts, the app should route to the SupplementUpload screen listing "Advanced Topics". Provide a small amount of pasted text and confirm the concept list updates before going to ConceptReview.

- [ ] **Step 4: Run full test suite one final time**

```bash
cd backend && npm test
```

Expected: all tests pass.
