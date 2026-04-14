# CLAUDE.md — StudyOS

Read this file fully at the start of every session. Load additional docs only when relevant to the current task.

---

## What this project is

StudyOS is a full-stack student dashboard. Users upload a course syllabus PDF, AI generates a day-by-day concept study plan for the semester. Users track grades, view a daily digest, and adjust their plan manually.

**This is an open source portfolio project. Code must be clean, typed, and well-structured — it will be read by others on GitHub.**

---

## Stack (do not change without being told)

| Layer | Technology |
|---|---|
| Frontend | Next.js 14 (App Router), shadcn/ui, Tailwind CSS |
| Auth | Supabase (Google + Apple OAuth only) |
| Backend | FastAPI, Python 3.11+, SQLAlchemy (async) |
| Database | PostgreSQL on Railway |
| Cache | Redis on Railway |
| AI | Anthropic Claude API (`claude-sonnet-4-20250514`) |
| PDF parsing | pypdf |
| Email | Resend |
| Hosting | Vercel (frontend) + Railway (backend + DB) |

---

## Repo structure

```
studyos/
├── CLAUDE.md
├── docs/
│   ├── DATABASE.md
│   ├── API.md
│   ├── AI_PROMPTS.md
│   ├── FRONTEND.md
│   ├── DECISIONS.md
│   └── ERRORS.md
├── frontend/
│   ├── app/
│   ├── components/
│   └── lib/
└── backend/
    ├── routers/
    ├── services/
    ├── models/
    └── db/
```

---

## Core conventions

- TypeScript everywhere in frontend. No `any`.
- Python type hints everywhere in backend. Pydantic for all request/response shapes.
- All API calls go through `frontend/lib/api.ts`. Never call `fetch()` directly in a component.
- All Claude API calls go in `backend/services/claude.py`. No other file imports `anthropic`.
- All routes require Supabase JWT auth except `GET /health`.
- Migrations are raw SQL files in `backend/db/migrations/`, numbered `001_`, `002_`, etc.
- Never hardcode secrets, URLs, or model names.

---

## How to run locally

```bash
# Backend
cd backend && source venv/bin/activate
uvicorn main:app --reload --port 8000

# Frontend
cd frontend && npm run dev     # localhost:3000
```

---

## Docs index — load these when relevant

| File | Load when you are... |
|---|---|
| `docs/DATABASE.md` | Writing migrations, queries, or anything touching the DB schema |
| `docs/API.md` | Writing or consuming any backend route |
| `docs/AI_PROMPTS.md` | Working on syllabus parsing, plan generation, or the daily digest |
| `docs/FRONTEND.md` | Writing React components, pages, or anything in `frontend/` |
| `docs/DECISIONS.md` | Unsure about an architectural choice or being asked to change the stack |
| `docs/ERRORS.md` | Hitting a bug — check here first before debugging from scratch |

---

## Current build phase

> Update these bullets at the start of each session.

- **Phase:** Phase 1 — Core foundation (weeks 1–3)
- **Working on:** [current task]
- **Done:** [completed items]
- **Next:** [next 2–3 items]

Full phase plan: `PLAN.md`