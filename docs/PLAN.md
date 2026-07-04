> **Historical — superseded.** This document describes the original
> pre-implementation plan: a Next.js + FastAPI + Supabase + PostgreSQL +
> Redis + Resend stack that was never built. It's kept for historical
> reference only — do not use it to guide implementation or onboarding.
>
> For the actual product scope, see [`brd.md`](../brd.md). For the current
> stack and conventions, see [`CLAUDE.md`](../CLAUDE.md) and
> [`README.md`](../README.md). For the latest implementation status, see
> [`docs/superpowers/specs/2026-07-02-finish-studyos-v2-design.md`](superpowers/specs/2026-07-02-finish-studyos-v2-design.md).

---

# StudyOS — build plan

## Project overview

StudyOS is a full-stack student dashboard where users upload a course syllabus (PDF), and the app uses AI to generate a day-by-day concept study plan for the semester. Users can track grades, view a daily digest of what to study, and manually adjust their plan.

**Target user:** College students juggling multiple courses  
**Core value prop:** Upload a syllabus once, get a personalized study schedule for the whole semester  
**Distribution:** Open source on GitHub — self-hosted, contributors bring their own API keys  

---

## Tech stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | Next.js 14 (App Router) | SSR, file-based routing, deploys to Vercel in one click |
| UI | shadcn/ui + Tailwind CSS | Clean components, easy to customize |
| Auth | Supabase Auth (Google SSO) | Free, handles sessions, integrates with PostgreSQL |
| Backend | FastAPI (Python) | Fast to write, Pydantic typing, native Python PDF + AI libs |
| Primary DB | PostgreSQL (Railway) | Relational, scalable, free tier for small projects |
| Cache | Redis (Railway) | Session caching, background job queues |
| AI | Claude API (claude-sonnet-4-20250514) | Syllabus parsing, study plan generation, daily digest |
| PDF parsing | pypdf + Claude API | Extract raw text, then AI structures it |
| Email | Resend (free tier) | Daily digest emails |
| Hosting | Vercel (frontend) + Railway (backend + DB) | Easy deploys, both have free tiers |

---

## Database schema

```sql
-- Users (managed by Supabase Auth, extended here)
users (
  id          UUID PRIMARY KEY,
  email       TEXT UNIQUE NOT NULL,
  name        TEXT,
  created_at  TIMESTAMP DEFAULT NOW()
)

-- Courses (one per uploaded syllabus)
courses (
  id          UUID PRIMARY KEY,
  user_id     UUID REFERENCES users(id),
  name        TEXT NOT NULL,         -- e.g. "CS 1114"
  semester    TEXT,                  -- e.g. "Fall 2025"
  color       TEXT,                  -- hex color for UI
  created_at  TIMESTAMP DEFAULT NOW()
)

-- Topics extracted from the syllabus
topics (
  id           UUID PRIMARY KEY,
  course_id    UUID REFERENCES courses(id),
  name         TEXT NOT NULL,        -- e.g. "Binary trees"
  week_number  INT,                  -- week of semester it belongs to
  priority     INT DEFAULT 1         -- higher = closer to exam, studied more often
)

-- Deadlines extracted from the syllabus
deadlines (
  id          UUID PRIMARY KEY,
  course_id   UUID REFERENCES courses(id),
  title       TEXT NOT NULL,         -- e.g. "Midterm 1"
  due_date    DATE NOT NULL,
  type        TEXT                   -- 'exam' | 'homework' | 'project' | 'quiz'
)

-- Daily study plan (one row per concept per day)
study_days (
  id          UUID PRIMARY KEY,
  user_id     UUID REFERENCES users(id),
  course_id   UUID REFERENCES courses(id),
  topic_id    UUID REFERENCES topics(id),
  date        DATE NOT NULL,
  completed   BOOLEAN DEFAULT FALSE,
  skipped     BOOLEAN DEFAULT FALSE
)

-- Grade tracker
grades (
  id          UUID PRIMARY KEY,
  course_id   UUID REFERENCES courses(id),
  assignment  TEXT NOT NULL,
  score       NUMERIC,
  max_score   NUMERIC,
  weight      NUMERIC,               -- percentage weight toward final grade
  submitted_at DATE
)
```

---

## API routes (FastAPI)

```
POST   /auth/session              — validate Supabase JWT, create server session
GET    /users/me                  — return current user profile

POST   /courses                   — create a course (triggers syllabus parse if PDF attached)
GET    /courses                   — list all courses for current user
DELETE /courses/{id}              — delete a course and all related data

POST   /courses/{id}/upload       — upload syllabus PDF, run AI parse, populate topics + deadlines
GET    /courses/{id}/topics       — list all topics for a course
GET    /courses/{id}/deadlines    — list all deadlines for a course

GET    /plan/today                — return today's study concepts across all courses
GET    /plan/week                 — return this week's plan
PATCH  /plan/{study_day_id}       — mark complete, skip, or reschedule

GET    /grades/{course_id}        — get all grades for a course
POST   /grades/{course_id}        — log a new grade entry
GET    /grades/{course_id}/summary — return running weighted average

GET    /digest/preview            — preview today's digest (same content as the email)
POST   /digest/send               — manually trigger digest email (also runs on a cron)
```

---

## Claude API usage

### 1. Syllabus parsing prompt

Used when a user uploads a PDF. The raw PDF text is extracted with `pypdf` first, then sent to Claude.

**Goal:** Extract all topics, deadlines, and exam dates from unstructured syllabus text.

**Expected output:** Structured JSON with `topics[]` and `deadlines[]`.

### 2. Study plan generation prompt

Called after syllabus parsing. Given the list of topics, deadlines, and the semester start date, Claude generates a day-by-day schedule.

**Goal:** Distribute topics across the semester with higher review frequency near exams.

**Expected output:** Array of `{ date, topic_id, course_id }` objects.

### 3. Daily digest prompt

Runs every morning via cron job. Given the user's incomplete topics and upcoming deadlines, Claude writes a short, friendly summary of what to do today.

**Goal:** "Today you should review Binary Trees (CS 1114) and start your Physics problem set due Friday."

**Expected output:** 2–4 sentence plain-text digest.

---

## Phase 1 — weeks 1–3: core foundation

**Goal:** A working app where a user can log in, upload a syllabus, and see a generated study plan.

### Week 1 — project setup + auth
- [ ] Initialize Next.js project with Tailwind + shadcn/ui
- [ ] Initialize FastAPI project with Pydantic models
- [ ] Set up Supabase project, configure Google + Apple OAuth
- [ ] Connect frontend auth to FastAPI via JWT validation middleware
- [ ] Set up PostgreSQL on Railway, run initial migrations
- [ ] Deploy frontend to Vercel, backend to Railway (do this early, not at the end)
- [ ] Basic layout: sidebar nav, empty dashboard shell

### Week 2 — syllabus upload + AI parsing
- [ ] Build PDF upload UI (drag-and-drop, file input)
- [ ] Backend: receive PDF, extract text with `pypdf`
- [ ] Call Claude API with syllabus text, parse JSON response
- [ ] Save extracted `topics` and `deadlines` to PostgreSQL
- [ ] Display parsed topics and deadlines in a review screen before confirming
- [ ] Handle parsing errors gracefully (bad PDF, unreadable format)

### Week 3 — study plan generation + dashboard
- [ ] Call Claude API to generate day-by-day plan from topics + deadlines
- [ ] Save `study_days` rows to database
- [ ] Build dashboard: today's concepts, this week's plan, upcoming deadlines
- [ ] Basic course cards showing name, color, number of topics
- [ ] Mark concept as done (PATCH `/plan/{id}`)

**Phase 1 exit criteria:** A user can sign in with Google, upload a real syllabus PDF, and see a day-by-day study plan on their dashboard.

---

## Phase 2 — weeks 4–6: daily experience

**Goal:** Make the app something students actually open every day.

### Week 4 — grade tracker
- [ ] Grade entry form: assignment name, score, max score, weight
- [ ] Running weighted average calculation per course
- [ ] Grade summary card on course page
- [ ] Visual progress bar toward target grade

### Week 5 — plan management
- [ ] "Today" view — single focused screen showing today's tasks across all courses
- [ ] Skip a concept (marks skipped, redistributes to a later day)
- [ ] Manual reschedule — pick a new date for a topic
- [ ] Multi-course load balancing: if two exams land the same week, spread study sessions evenly
- [ ] Spaced repetition logic: topics within 2 weeks of an exam get daily review

### Week 6 — background jobs + Redis
- [ ] Set up Redis on Railway
- [ ] Daily cron job: generate and send digest email via Resend
- [ ] Cache today's plan in Redis (avoid re-querying DB on every page load)
- [ ] Digest preview page: shows what the email will say before it sends

**Phase 2 exit criteria:** The app sends a useful daily email, grades are tracked per course, and users can manually adjust their plan.

---

## Phase 3 — weeks 7–8: polish + portfolio

**Goal:** Make it look good, work on mobile, and be something worth open sourcing and showing to interviewers.

### Week 7 — data visualization + mobile
- [ ] Progress chart per course: % of topics completed over time (recharts or Chart.js)
- [ ] Deadline timeline: visual calendar showing all exams and due dates
- [ ] Mobile-responsive layout (test on phone — this will be used at VT)
- [ ] Loading states, skeleton screens, empty states (no courses added yet, etc.)
- [ ] Error handling across all API calls (not just console.log)

### Week 8 — open source release
- [ ] Write a thorough README: what the project does, architecture overview, setup instructions, and screenshots
- [ ] Add `.env.example` files for both `frontend/` and `backend/` with every required variable name and a one-line description of each
- [ ] Demo mode: pre-loaded sample syllabus so anyone can try it without signing up or providing API keys
- [ ] Add `MIT LICENSE` file
- [ ] Add `CONTRIBUTING.md` with local dev setup steps (backend venv, DB migrations, frontend install)
- [ ] Add to GitHub profile pinned repos
- [ ] Write a 3-bullet resume entry describing the project

**Phase 3 exit criteria:** The repo is public on GitHub, runnable by anyone who follows the README, has a working demo mode, and is polished enough to show an interviewer or walk through in a technical screen.

---

## Folder structure

```
studyos/
├── frontend/                   # Next.js app
│   ├── app/
│   │   ├── (auth)/             # login, signup pages
│   │   ├── dashboard/          # main dashboard
│   │   ├── courses/[id]/       # per-course view
│   │   ├── today/              # daily focus view
│   │   └── grades/             # grade tracker
│   ├── components/
│   │   ├── ui/                 # shadcn/ui components
│   │   ├── course-card.tsx
│   │   ├── study-plan.tsx
│   │   └── grade-tracker.tsx
│   └── lib/
│       ├── api.ts              # typed fetch wrapper for FastAPI
│       └── supabase.ts         # Supabase client
│
├── backend/                    # FastAPI app
│   ├── main.py
│   ├── routers/
│   │   ├── auth.py
│   │   ├── courses.py
│   │   ├── plan.py
│   │   ├── grades.py
│   │   └── digest.py
│   ├── services/
│   │   ├── claude.py           # all Claude API calls live here
│   │   ├── pdf_parser.py       # pypdf extraction
│   │   ├── plan_generator.py   # study plan logic
│   │   └── email.py            # Resend integration
│   ├── models/                 # Pydantic models
│   └── db/
│       ├── connection.py       # SQLAlchemy setup
│       └── migrations/         # SQL migration files
│
└── README.md
```

---

## Environment variables

```
# Frontend (.env.local)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_API_URL=https://your-railway-app.railway.app

# Backend (.env)
SUPABASE_JWT_SECRET=
DATABASE_URL=postgresql://...
REDIS_URL=redis://...
ANTHROPIC_API_KEY=
RESEND_API_KEY=
```

---

## Key decisions and rationale

- **Why FastAPI over Node/Express?** Python gives access to `pypdf` and the Anthropic Python SDK natively, without bridging. Pydantic models also make the API self-documenting.
- **Why Supabase for auth?** Google SSO in one afternoon. Handles token refresh, session management, and integrates directly with PostgreSQL.
- **Why Railway over AWS/GCP?** Appropriate complexity for a solo summer project. Postgres + Redis + FastAPI all on one platform, free tier is sufficient, and it's still a real production deployment worth mentioning on a resume.
- **Why not a monorepo with one framework?** Keeping frontend and backend separate makes the architecture clearer and mirrors what you'll see at internships. It's also easier to explain in an interview.
- **Why Claude for plan generation and not a deterministic algorithm?** Syllabi are wildly inconsistent in format. Claude handles dirty, unstructured PDF text far better than regex or rule-based parsers. The plan generation also benefits from natural language reasoning about which topics are foundational vs. review.