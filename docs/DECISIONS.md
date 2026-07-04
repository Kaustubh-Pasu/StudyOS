# DECISIONS.md — StudyOS

Load this file when unsure about an architectural choice or being asked to
change the stack. These decisions are deliberate; don't suggest alternatives
unless explicitly asked to reconsider. The product spec is `brd.md`.

---

## Locked decisions

**Backend is Node.js + Express.**
One language across the stack (JS front and back), tiny surface area, and the
Gemini JS SDK is first-class. Don't reach for FastAPI/Django/Nest.

**AI is the Google Gemini API (`gemini-2.5-flash`).**
All model calls live in `backend/src/services/gemini.js` — no other file imports
`@google/generative-ai`. Add a new function there if you need a new AI feature.
The model name is read from `GEMINI_MODEL` (default `gemini-2.5-flash`); never
hardcode it elsewhere.

**Storage is local JSON files under `backend/data/`.**
`courses/<id>.json`, `preferences.json`, `schedule.json`. This is a personal,
single-user, local tool — a database would be overhead. All writes are atomic
(write a `.tmp` file, then `rename` it into place) so a crash mid-write can't
corrupt a data file. Paths go through `backend/src/lib/paths.js`; don't build
`data/` paths by hand.

**No auth.**
StudyOS runs on your own machine for your own use. There are no accounts,
sessions, or tokens. Don't add Supabase/Auth.js/JWT.

**Frontend is Vite + React (plain JSX, no TypeScript).**
Match the existing style. All HTTP goes through `frontend/src/lib/api.js`
(`API_BASE`); components never hardcode the backend URL.

**The scheduler is deterministic, not LLM-generated.**
`backend/src/services/scheduler.js` `generateSchedule()` is a pure function:
given courses + preferences it lays concepts onto available days, front-loading
by assessment proximity, then module order, then difficulty. The LLM is used for
the *fuzzy* parts (parsing messy syllabi, scoring concept difficulty, and
understanding chat intent) — but the day-by-day plan is deterministic so it's
reliable, unit-testable, free to regenerate, and reproducible. Keep scheduling
logic out of Gemini.

**Regeneration preserves completed work.**
`generateSchedule` takes an optional `prevSchedule`; concepts already marked
complete are not re-scheduled. Rescheduling always starts from *today* — it never
lays tasks on past dates.

**Deployment is Docker Compose.**
A Node image for the backend and an nginx image serving the built frontend.
The only required secret is `GEMINI_API_KEY`.

---

## Why these choices

- **Gemini over other providers** — generous free tier for a personal tool, and
  strong at coercing dirty syllabus text into strict JSON (with a retry prompt as
  a backstop). Swapping providers would only touch `services/gemini.js`.
- **Local JSON over a database** — zero setup for someone cloning the repo, and
  the data model (a handful of documents keyed by date/id) doesn't need
  relational queries. Atomic writes cover the only real integrity risk.
- **Deterministic scheduler over "ask the LLM for a schedule"** — a rules-based
  engine gives consistent, explainable plans, costs nothing to re-run on every
  edit, and can be covered by fast unit tests. LLM-authored schedules would be
  non-reproducible and slow.
- **No TypeScript** — keeps the portfolio approachable and the toolchain minimal;
  the codebase is small enough that plain JSX stays readable.
