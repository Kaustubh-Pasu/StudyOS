# CLAUDE.md — StudyOS

Read this file fully at the start of every session. Load additional docs
from `docs/` only when relevant to the current task.

---

## What this project is

StudyOS is a personal, local-only study planner. You upload a course
syllabus (PDF or pasted text), an AI model extracts modules and concepts, and the
app generates a day-by-day study schedule for the semester — weighted by
concept difficulty and proximity to quizzes/exams. You track daily progress,
view the plan as a list or calendar, and reschedule through a chatbot when
you fall behind or your availability changes.

**This is an open source portfolio project. Code must be clean and
well-structured — it will be read by others on GitHub.**

---

## Stack (do not change without being told)

| Layer | Technology |
|---|---|
| Frontend | Vite 5 + React 18 (plain JS/JSX), single-file CSS (`frontend/src/index.css`) |
| Backend | Node.js 24 + Express 4 |
| AI | User's choice: Gemini (default), OpenAI, Anthropic, Mistral, Ollama, LM Studio, OpenAI-compatible |
| Storage | SQLite (`node:sqlite`, built into Node 24) in `backend/data/studyos.db`; AI settings stay in `settings.json` |
| Auth | None — personal, local, single-user tool |
| Tests | Jest + Supertest (backend), Vitest (frontend) |
| Deploy | Docker Compose (Node backend image + nginx-served frontend image) |

---

## Repo structure

```
studyos/
├── CLAUDE.md
├── README.md
├── brd.md
├── dev-flow.md
├── docker-compose.yml
├── docs/
│   ├── API.md
│   ├── DATABASE.md
│   ├── AI_PROMPTS.md
│   ├── FRONTEND.md
│   ├── DECISIONS.md
│   ├── ERRORS.md
│   └── PLAN.md            # historical — superseded, see banner at top
├── frontend/
│   ├── Dockerfile
│   └── src/
│       ├── App.jsx
│       ├── components/
│       └── lib/
│           ├── api.js      # exports API_BASE
│           └── calendar.js
└── backend/
    ├── Dockerfile
    └── src/
        ├── index.js
        ├── routes/
        ├── db/              # all data access: index.js (open, schema versions), courses.js,
        │                    # preferences.js, plan.js, importJson.js (one-time import)
        ├── services/
        │   ├── ai.js        # prompts + validation for every AI feature
        │   ├── providers/   # catalog.js (provider data) + one adapter per API style
        │   ├── scheduler.js # pure: places work, finds what misses, suggests a fix
        │   └── planner.js   # loads data, runs the scheduler, saves the plan
        ├── lib/             # paths.js, settings.js, dates.js, today.js, errors.js
        └── __tests__/
```

---

## Core conventions

- No TypeScript. Plain JSX, matching the surrounding style exactly.
- All frontend HTTP calls use `API_BASE` from `frontend/src/lib/api.js`.
  Never hardcode the backend URL in a component.
- AI features go through `backend/src/services/ai.js`, which calls
  `services/providers`. Only `providers/gemini.js` and `providers/anthropic.js`
  import a provider SDK. No provider-specific code in routes or `ai.js`.
- API keys never appear in responses, errors or logs.
- Only `backend/src/db/index.js` requires `node:sqlite`. Routes and services
  read and write data through the modules in `backend/src/db/`, never with SQL
  of their own. Changes to the schema are a new entry at the end of
  `MIGRATIONS` in `db/index.js`; never edit an entry that has shipped.
- Backend data-file paths go through `backend/src/lib/paths.js` (`dataDir`,
  `databasePath`, `settingsFilePath`, and the legacy `prefsFilePath`,
  `schedulePath`, `coursesDir` the import reads). Don't build `data/` paths
  by hand elsewhere.
- Writes to `settings.json`, the only JSON data file left, are atomic: write to
  a `.tmp` file, then `rename` it into place. The database needs no such
  step; use `transaction()` from `db/index.js` for multi-statement changes.
- Dates are `YYYY-MM-DD` strings. The browser sends its own date as `today`
  (`lib/today.js` checks it); never read the server clock for what "today"
  means to the student. Date arithmetic goes through `lib/dates.js`.
- Keep functions small and single-purpose; separate pure logic (e.g.
  `scheduler.js`, which has no I/O, clock or randomness) from I/O.
- Routes report caller mistakes by throwing `RequestError` (`lib/errors.js`)
  and answer with `sendError`; error bodies are `{ "error": "message" }`.
- Never hardcode secrets, URLs, or model names.

---

## How to run locally

```bash
# Backend — http://localhost:3001
cd backend && npm install && npm run dev   # needs Node 24+

# Frontend — http://localhost:5173
cd frontend && npm install && npm run dev
```

Or via Docker: `cp .env.example .env`, then
`docker compose up --build`, then choose an AI provider in Settings (see `README.md`).

---

## How to run tests

```bash
cd backend && npm test    # Jest + Supertest
cd frontend && npm test   # Vitest
```

---

## Docs index — load these when relevant

| File | Load when you are... |
|---|---|
| `docs/API.md` | Writing or consuming any backend route |
| `docs/DATABASE.md` | Touching the SQLite schema, the import, or `backend/data/` |
| `docs/AI_PROMPTS.md` | Working on syllabus parsing, the setup chat, or the rescheduler |
| `docs/FRONTEND.md` | Writing React components or anything in `frontend/` |
| `docs/DECISIONS.md` | Unsure about an architectural choice, or asked to change the stack |
| `docs/ERRORS.md` | Debugging a failure or unexpected behavior |

The desktop app (`desktop/`) bundles Electron 31, which lacks `node:sqlite`, so
desktop builds won't work until Electron is upgraded. Use Docker or the local
dev servers.

`docs/PLAN.md` is historical (a pre-implementation plan for a stack that was
never built) — see the banner at the top of that file. `brd.md` is the
current product spec.
