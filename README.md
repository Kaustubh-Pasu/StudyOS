# StudyOS

StudyOS turns a course syllabus into a day-by-day study plan — it tells you
exactly what to study today, not just what's due and when.

It's a personal tool: upload a syllabus, and Gemini extracts every module
and concept, weights them by difficulty and how close they are to a quiz or
exam, and StudyOS lays them out across the days you're actually free to
study. No accounts, no cloud database — everything runs locally and your
data lives in plain JSON files next to the backend code.

---

## Features

- **Syllabus upload & parsing** — PDF or pasted text, per course. Gemini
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
  prioritizing concepts closest to their next assessment.
- **Daily + calendar schedule views** — work the plan as a focused daily
  list, or see the whole month at a glance.
- **Chatbot rescheduler** — tell it you missed some days or your
  availability changed; it regenerates the schedule without losing
  completed work or scheduling into the past.
- **Multi-course management** — see every course you've added with
  module/concept counts, add another from the Courses view or the
  schedule's empty state, and remove one when a semester ends.

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | Vite 5 + React 18 (plain JS/JSX), single-file CSS (`frontend/src/index.css`) |
| Backend | Node.js 20 + Express 4 |
| AI | Google Gemini (`@google/generative-ai`, model `gemini-2.5-flash`) |
| Storage | Local JSON files under `backend/data/` — no database |
| Auth | None — personal, local, single-user tool |
| Tests | Jest + Supertest (backend), Vitest (frontend) |
| Deploy | Docker Compose (Node backend image + nginx-served frontend image) |
| Desktop | Self-contained macOS app via Electron 31 + electron-builder (`desktop/`) |

---

## Quickstart (Docker)

```bash
cp .env.example .env
# edit .env and set GEMINI_API_KEY

docker compose up --build
```

Open **http://localhost:3000**. The frontend container serves on port 80
internally (mapped to host `3000`); the backend listens on `3001` (mapped
1:1) and the frontend is built to call it at `http://localhost:3001` — see
`docker-compose.yml`.

---

## Local development (without Docker)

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

StudyOS also ships as a self-contained macOS app — double-click to launch,
with no terminal and no separate server to start. The Electron shell in
`desktop/` forks the existing Express backend as a child process, points its
data directory at `~/Library/Application Support/StudyOS/`, and has that
backend serve the built React frontend. The whole app therefore runs on a
single local origin: no CORS, and nothing exposed to the network (the
bundled backend binds `127.0.0.1` only).

Because a shipped app has no `.env`, you enter your Gemini API key once in
the app's **Settings** screen; it's saved in that data directory and read
per request.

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

## Required environment variables

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Your Google Gemini API key. |
| `GEMINI_MODEL` | No | Overrides the default model (`gemini-2.5-flash`). |
| `DATA_DIR` | No | Overrides where JSON data is stored (defaults to `backend/data`; set to `/app/data` in Docker). |
| `PORT` | No | Backend port (defaults to `3001`). |
| `HOST` | No | Interface the backend binds to (defaults to all interfaces; the desktop app sets `127.0.0.1` for loopback-only). |
| `FRONTEND_DIST` | No | If set, the backend also serves this built frontend directory (used by the desktop app for same-origin serving). |
| `FRONTEND_URL` | No | Overrides the CORS-allowed origin (defaults to `http://localhost:5173` and `http://localhost:3000`). |
| `VITE_API_BASE` | No | Frontend build-time override for the backend URL (defaults to `http://localhost:3001`). |

See `.env.example` for a template — `GEMINI_API_KEY` is the only secret
StudyOS needs.

---

## Running tests

```bash
cd backend && npm test    # Jest + Supertest
cd frontend && npm test   # Vitest
```

---

## Data storage

StudyOS has no database. All state lives in JSON files under
`backend/data/` (gitignored, created automatically on first write):

```
backend/data/
├── courses/
│   └── <courseId>.json    # one file per course: modules, concepts, assessment dates
├── preferences.json        # available days, daily hours, per-course study mode
└── schedule.json           # the generated schedule, keyed by date
```

See `docs/DATABASE.md` for the exact shape of each file.

---

## Project layout

```
studyos/
├── backend/
│   ├── src/
│   │   ├── index.js              # Express app + route mounting
│   │   ├── routes/                # upload, chat, preferences, schedule, courses, settings
│   │   ├── services/
│   │   │   ├── gemini.js          # all Gemini calls live here
│   │   │   └── scheduler.js       # pure scheduling logic
│   │   ├── lib/paths.js           # data directory / file path helpers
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
- [`docs/DATABASE.md`](docs/DATABASE.md) — the local JSON data model
- [`docs/AI_PROMPTS.md`](docs/AI_PROMPTS.md) — the Gemini prompts
- [`docs/FRONTEND.md`](docs/FRONTEND.md) — component map and view flow
- [`CLAUDE.md`](CLAUDE.md) — conventions for AI-assisted development

---

## A note on scope

StudyOS is built for one person, running locally or on a private server they
control. There's no login, no multi-user support, and no cloud database —
that tradeoff is what keeps the project simple and easy to self-host. See
`brd.md` for the full product scope.

---

## License

MIT — see [`LICENSE`](LICENSE).
