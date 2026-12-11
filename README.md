# StudyOS

StudyOS turns a course syllabus into a day-by-day study plan — it tells you
exactly what to study today, not just what's due and when.

It's a personal tool: upload a syllabus, and the AI model you choose, hosted or
local, extracts every module and concept. StudyOS weights them by difficulty
and how close they are to a quiz or exam, and lays them out across the days
you're actually free to study. No accounts, no cloud service — your data lives
in a single SQLite file next to the backend code.

---

## Features

- **Bring your own AI** — Gemini, OpenAI, Anthropic, Mistral, Ollama, LM Studio
  or any OpenAI-compatible server.
- **Syllabus upload & parsing** — PDF or pasted text, per course. The AI
  returns structured modules, concepts, difficulty scores, and assessment
  dates.
- **Ambiguous-syllabus supplement** — if a module comes back with no
  concepts (e.g. the syllabus just lists textbook chapters), StudyOS flags
  it and lets you upload a textbook excerpt or notes to extract concepts
  from instead.
- **Setup chat** — a short conversation with the assistant collects your
  available days, daily study hours, and per-course mode (On Pace vs.
  Ahead) before generating a plan. Revisitable any time.
- **Schedule generation** — a day-by-day plan across every course,
  prioritizing concepts closest to their next assessment. Every concept is
  placed, and if work won't fit in your daily hours before a quiz or exam,
  StudyOS says which one and what would fix it.
- **Progress you can trust** — finished work is stored apart from the plan, so
  rescheduling never erases it.
- **Daily + calendar schedule views** — work the plan as a focused daily
  list, or see the whole month at a glance.
- **Chatbot rescheduler** — tell it you missed some days or your
  availability changed; it rebuilds the plan from today without losing
  completed work or scheduling into the past. **Ahead** aims to finish a
  course's modules a week before each assessment.
- **Multi-course management** — see every course you've added with
  module/concept counts, add another from the Courses view or the
  schedule's empty state, and remove one when a semester ends.

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | Vite 5 + React 18 (plain JS/JSX), single-file CSS (`frontend/src/index.css`) |
| Backend | Node.js 24 + Express 4 |
| AI | Your choice of provider — see [AI providers](#ai-providers) |
| Storage | SQLite (`node:sqlite`, built into Node 24) in `backend/data/studyos.db` |
| Auth | None — personal, local, single-user tool |
| Tests | Jest + Supertest (backend), Vitest (frontend) |
| Deploy | Docker Compose (Node backend image + nginx-served frontend image) |
| Desktop | Self-contained macOS app via Electron 31 + electron-builder (`desktop/`) — needs a newer Electron, see [Desktop app](#desktop-app-macos) |

---

## Quickstart (Docker)

```bash
cp .env.example .env
# optional: edit .env to set a provider, or choose one later in Settings

docker compose up --build
```

Open **http://localhost:3000**. The frontend container serves on port 80
internally (mapped to host `3000`); the backend listens on `3001` (mapped
1:1) and the frontend is built to call it at `http://localhost:3001` — see
`docker-compose.yml`. Both ports are published on `127.0.0.1` only, so other
computers on your network can't reach StudyOS (there is no login).

### Back up your data

Everything except your AI settings is in one database file in the `backend_data`
volume. To copy it out, stop the backend first so no write is half-finished:

```bash
docker compose stop backend
docker compose cp backend:/app/data/studyos.db ./studyos-backup.db
docker compose start backend
```

### Upgrading from the JSON version

Older versions kept data in `courses/`, `preferences.json` and `schedule.json`.
On first start, StudyOS imports them into the database automatically and leaves
the old files untouched. See [`docs/DATABASE.md`](docs/DATABASE.md).

---

## AI providers

Pick a provider in **Settings**, or set it in `.env`. You only need one.

| Provider | What you need | `.env` |
|---|---|---|
| Google Gemini (default) | [API key](https://aistudio.google.com/apikey) | `GEMINI_API_KEY` |
| OpenAI | [API key](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` |
| Anthropic | [API key](https://platform.claude.com/settings/keys) | `ANTHROPIC_API_KEY` |
| Mistral | [API key](https://console.mistral.ai/api-keys) | `MISTRAL_API_KEY` |
| Local (Ollama) | [Ollama](https://ollama.com) running, with a model pulled | `OLLAMA_BASE_URL` |
| LM Studio | [LM Studio](https://lmstudio.ai) with its local server started | `LMSTUDIO_BASE_URL` |
| OpenAI-compatible | The URL of any server with an OpenAI-style chat API | `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY` |

In Settings, **Load models** lists what the provider offers and checks that the
connection works. In `.env`, set `AI_PROVIDER` and `AI_MODEL`.

- **Privacy:** hosted providers receive your syllabus text and chat messages.
  Ollama and LM Studio keep them on your own computer.
- **Local model quality:** reading a syllabus means returning a lot of
  structured JSON. Very small models often get this wrong.
- **LM Studio:** load the model with a context length large enough for your
  syllabus. StudyOS can't set this for you.
- **Docker:** Ollama and LM Studio are reached at `host.docker.internal`. On
  Linux they must also listen beyond `127.0.0.1`, e.g. `OLLAMA_HOST=0.0.0.0`.

**Adding a provider:** if it has an OpenAI-style chat API, add one entry to
`backend/src/services/providers/catalog.js`. Otherwise, add an adapter next to
it with `generate` and `listModels`.

---

## Local development (without Docker)

Requires **Node.js 24 or newer** (the backend uses the built-in `node:sqlite`).
Run the backend and frontend in two terminals:

```bash
# Backend — http://localhost:3001
cd backend
npm install
npm run dev

# Frontend — http://localhost:5173
cd frontend
npm install
npm run dev
```

The backend reads its config from `.env` (or exported environment
variables). If you need the frontend dev server to call a backend at
something other than `http://localhost:3001`, set `VITE_API_BASE` in
`frontend/.env.local` — see `frontend/src/lib/api.js`.

---

## Desktop app (macOS)

> **Currently not buildable.** The desktop app bundles Electron 31, whose Node
> lacks `node:sqlite`, which the backend now needs. Desktop builds won't work
> until Electron is upgraded. Use Docker or the local dev servers meanwhile.

StudyOS also ships as a self-contained macOS app — double-click to launch,
with no terminal and no separate server to start. The Electron shell in
`desktop/` forks the existing Express backend as a child process, points its
data directory at `~/Library/Application Support/StudyOS/`, and has that
backend serve the built React frontend. The whole app therefore runs on a
single local origin: no CORS, and nothing exposed to the network (the
bundled backend binds `127.0.0.1` only).

Because a shipped app has no `.env`, you choose an AI provider in the app's
**Settings** screen; it's saved in that data directory and read per request.

```bash
cd desktop
npm install
npm start          # dev run against the repo's backend/ and frontend/dist
npm run dist       # build a distributable .app + .dmg into desktop/dist/
```

`npm run dist` first stages a production-only copy of the backend and a
same-origin frontend build (`scripts/prepare-resources.mjs`), then packages
them with electron-builder. The build is unsigned (no Apple Developer ID), so
the first launch needs a right-click → **Open** to get past Gatekeeper.

---

## Environment variables

All optional. Values saved in Settings take priority over the AI ones.

| Variable | Description |
|---|---|
| `AI_PROVIDER` | `gemini` (default), `openai`, `anthropic`, `mistral`, `ollama`, `lmstudio` or `openai-compatible`. |
| `AI_MODEL` | Model for `AI_PROVIDER`. Only Gemini has a default (`gemini-2.5-flash`). |
| `GEMINI_MODEL` | Gemini model, used when `AI_MODEL` doesn't apply. |
| Provider keys and URLs | See [AI providers](#ai-providers). |
| `DATA_DIR` | Overrides where the database and `settings.json` are stored (defaults to `backend/data`; set to `/app/data` in Docker). |
| `PORT` | Backend port (defaults to `3001`). |
| `HOST` | Interface the backend listens on. Defaults to `127.0.0.1`, so only this computer can connect; the Docker image sets `0.0.0.0`. There is no login, so be careful about opening it up. |
| `FRONTEND_DIST` | If set, the backend also serves this built frontend directory (used by the desktop app for same-origin serving). |
| `FRONTEND_URL` | Overrides the CORS-allowed origin (defaults to `http://localhost:5173` and `http://localhost:3000`). |
| `VITE_API_BASE` | Frontend build-time override for the backend URL (defaults to `http://localhost:3001`). |

See `.env.example` for a template.

---

## Running tests

```bash
cd backend && npm test    # Jest + Supertest
cd frontend && npm test   # Vitest
```

---

## Data storage

StudyOS keeps its data in a SQLite database under `backend/data/`
(gitignored, created automatically on first start):

```
backend/data/
├── studyos.db              # courses, concepts, preferences, the plan and finished work
└── settings.json           # AI provider, models and API keys (stored as plain text)
```

See `docs/DATABASE.md` for the tables, and how data from older versions is
imported.

---

## Project layout

```
studyos/
├── backend/
│   ├── src/
│   │   ├── index.js              # Express app + route mounting
│   │   ├── routes/                # upload, chat, preferences, schedule, courses, settings
│   │   ├── services/
│   │   │   ├── ai.js              # prompts and checks for every AI feature
│   │   │   ├── providers/         # one adapter per kind of AI provider
│   │   │   ├── scheduler.js       # pure scheduling logic
│   │   │   └── planner.js         # loads data, runs the scheduler, saves the plan
│   │   ├── db/                    # SQLite storage, schema versions, one-time JSON import
│   │   ├── lib/                   # paths, dates, today, errors, AI settings
│   │   └── __tests__/             # Jest + Supertest
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── App.jsx                 # view-state routing
│   │   ├── components/             # CourseCreation, SupplementUpload, ConceptReview,
│   │   │                           # SetupChat, ScheduleView, CalendarView,
│   │   │                           # RescheduleModal, CoursesView, Nav, Settings
│   │   └── lib/
│   │       ├── api.js              # API_BASE — the only place a base URL is defined
│   │       └── calendar.js         # calendar grid/date helpers
│   └── Dockerfile
├── desktop/                        # Electron shell → self-contained macOS app
│   ├── main.js                     # forks the backend, waits for /health, opens the window
│   ├── preload.js
│   ├── scripts/prepare-resources.mjs  # stages prod backend + same-origin frontend build
│   └── electron-builder.yml
├── docs/                           # API.md, DATABASE.md, AI_PROMPTS.md, FRONTEND.md, ...
├── docker-compose.yml
├── brd.md                          # product requirements
└── CLAUDE.md                       # conventions for AI-assisted development
```

---

## Documentation

- [`brd.md`](brd.md) — product requirements
- [`dev-flow.md`](dev-flow.md) — feature-by-feature build order
- [`docs/API.md`](docs/API.md) — backend routes
- [`docs/DATABASE.md`](docs/DATABASE.md) — the SQLite schema and the import of older data
- [`docs/AI_PROMPTS.md`](docs/AI_PROMPTS.md) — the AI prompts and provider adapters
- [`docs/FRONTEND.md`](docs/FRONTEND.md) — component map and view flow
- [`CLAUDE.md`](CLAUDE.md) — conventions for AI-assisted development

---

## A note on scope

StudyOS is built for one person, running locally or on a private server they
control. There's no login, no multi-user support, and no cloud service —
that tradeoff is what keeps the project simple and easy to self-host. See
`brd.md` for the full product scope.

---

## License

MIT — see [`LICENSE`](LICENSE).
