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
| Backend | Node.js 20 + Express 4 |
| AI | User's choice: Gemini (default), OpenAI, Anthropic, Mistral, Ollama, LM Studio, OpenAI-compatible |
| Storage | Local JSON files under `backend/data/` — no database |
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
        ├── services/
        │   ├── ai.js        # prompts + validation for every AI feature
        │   ├── providers/   # catalog.js (provider data) + one adapter per API style
        │   └── scheduler.js
        ├── lib/             # paths.js, settings.js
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
- Backend data-file paths go through `backend/src/lib/paths.js` (`dataDir`,
  `prefsFilePath`, `schedulePath`, `coursesDir`). Don't build `data/` paths
  by hand elsewhere.
- Writes to JSON data files are atomic: write to a `.tmp` file, then
  `rename` it into place.
- Keep functions small and single-purpose; separate pure logic (e.g.
  `scheduler.js`) from I/O.
- Never hardcode secrets, URLs, or model names.

---

## How to run locally

```bash
# Backend — http://localhost:3001
cd backend && npm install && npm run dev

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
| `docs/DATABASE.md` | Touching the shape of `backend/data/*.json` |
| `docs/AI_PROMPTS.md` | Working on syllabus parsing, the setup chat, or the rescheduler |
| `docs/FRONTEND.md` | Writing React components or anything in `frontend/` |
| `docs/DECISIONS.md` | Unsure about an architectural choice, or asked to change the stack |
| `docs/ERRORS.md` | Debugging a failure or unexpected behavior |

`docs/PLAN.md` is historical (a pre-implementation plan for a stack that was
never built) — see the banner at the top of that file. `brd.md` is the
current product spec.
