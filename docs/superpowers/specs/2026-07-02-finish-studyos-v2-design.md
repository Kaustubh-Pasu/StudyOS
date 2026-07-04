# StudyOS — Finish & Ship v2 (Orchestrated)

**Date:** 2026-07-02
**Status:** Approved (autonomous delegation via `/goal`)
**Author:** Orchestrator (Claude)

This spec is the single source of truth for the agent teams finishing StudyOS.
Read it fully before implementing. The prior plan
`2026-06-02-finish-studyos.md` is **already executed** — this is the next
increment.

---

## Ground truth: the REAL stack

The authoritative product doc is `brd.md`. The real, running stack is:

| Layer | Technology |
|---|---|
| Frontend | Vite 5 + React 18 (plain JS/JSX), single-file CSS (`index.css`) |
| Backend | Node.js 20 + Express 4 |
| AI | Google Gemini (`@google/generative-ai`, `gemini-2.5-flash`) |
| Storage | Local JSON files under `backend/data/` (no database) |
| Auth | None (personal, local, single-user tool) |
| Tests | Jest + Supertest (backend), Vitest (frontend) |
| Deploy | Docker Compose (backend Node image, frontend nginx image) |

**`docs/PLAN.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/AI_PROMPTS.md`,
`docs/FRONTEND.md`, and `CLAUDE.md` describe a DEAD Next.js/FastAPI/Supabase/
Postgres stack. They are stale and misleading. Ignore them for implementation;
WP-D reconciles them.**

### Conventions (match existing code)
- No TypeScript. Plain JSX. Match the surrounding style exactly.
- Frontend never calls `fetch()` with a bare URL — use `API_BASE` from `lib/api.js`.
- All Gemini calls live in `backend/src/services/gemini.js`. No other file imports the SDK.
- Backend path helpers live in `backend/src/lib/paths.js` (`dataDir`, `prefsFilePath`, `schedulePath`, `coursesDir`).
- Writes to JSON files are atomic (write `.tmp`, then `rename`).
- No hardcoded secrets, URLs, or model names.
- Keep functions small and single-purpose. Pure logic separated from I/O where practical.

---

## Data shapes (current)

Course file `backend/data/courses/<id>.json`:
```json
{ "id": "cs101-abc", "name": "CS 101", "createdAt": "ISO",
  "confirmedAt": "ISO?",
  "modules": [ { "name": "Arrays",
    "concepts": [ { "name": "Dynamic arrays", "difficulty": 2 } ],
    "assessmentDates": [ { "type": "quiz", "date": "YYYY-MM-DD", "description": "" } ] } ] }
```
Preferences `backend/data/preferences.json`:
```json
{ "availableDays": ["Monday","Wednesday","Friday"], "dailyHours": 2,
  "courseModes": { "cs101-abc": "on-pace" } }
```
Schedule `backend/data/schedule.json` (keyed by date):
```json
{ "2026-07-06": [ { "id": "uuid", "conceptName": "Dynamic arrays",
    "courseName": "CS 101", "courseId": "cs101-abc", "difficulty": 2,
    "completed": false } ] }
```

---

## Work Packages

Each WP is executed by an agent team: **developer → code reviewer → QA tester**,
looping until the reviewer and QA report no issues, then orchestrator review.

### WP-A — Finalize the Calendar feature (already built, uncommitted)
The calendar is implemented (`frontend/src/lib/calendar.js`,
`frontend/src/lib/calendar.test.js`, `frontend/src/components/CalendarView.jsx`)
and wired into `ScheduleView.jsx` via a Day/Calendar toggle with CSS in
`index.css`. Also uncommitted: a scheduler bug-fix (window + over-budget concept)
with a test, and 3 sample syllabus PDFs.

Scope:
- Audit calendar correctness, keyboard/screen-reader a11y, and visual polish.
- Fix the minor inconsistency where "today with no work" renders an enabled
  button whose click does nothing — either make it a clear no-op affordance or
  let it select today and show the empty-day state. Pick the cleaner option.
- Confirm `npm test` (frontend) and `npm test` (backend) both pass, and
  `npm run build` (frontend) succeeds.
- Do NOT expand scope. This is finalize + verify.

### WP-B — Backend: multi-course management API + completion preservation (TDD)
1. **New `backend/src/routes/courses.js`**, mounted at `/courses` in `index.js`:
   - `GET /courses` → array of course summaries:
     `{ id, name, moduleCount, conceptCount, assessmentCount, createdAt, confirmedAt }`.
     Reads every `*.json` in `coursesDir()`; returns `[]` if the dir is absent.
   - `DELETE /courses/:id` → delete `<id>.json` (guard against path traversal:
     reject ids containing `/`, `\`, or `..`). 404 if not found. On success, if
     `preferences.json` exists, **regenerate `schedule.json`** from the remaining
     courses (preserving completion, see below); if no courses remain, delete
     `schedule.json`. Also drop the deleted course's key from
     `preferences.courseModes` and persist prefs. Return `{ ok: true }`.
2. **Scheduler completion preservation.** Extend
   `generateSchedule(courses, prefs, startStr, prevSchedule = null)`:
   - Build `completedKeys` = set of `` `${courseId}::${conceptName}` `` for every
     task with `completed === true` in `prevSchedule`.
   - **Skip** any concept whose key is in `completedKeys` (finished work is not
     re-scheduled). With `prevSchedule = null` behavior is unchanged (initial
     generation schedules everything).
   - Keep the existing signature backward-compatible (4th arg optional).
   - Document the `(courseId, conceptName)` matching tradeoff (duplicate concept
     names within a course collapse) in a comment.
3. **Wire prevSchedule + regenerate-from-today** into callers:
   - `POST /schedule/generate`: pass the existing schedule (if any) as
     `prevSchedule` so a re-generate preserves completion.
   - `chat.js` reschedule mode: for BOTH `reschedule` and `update_preferences`
     actions, regenerate from **today** (clamp — never schedule into the past)
     and pass the old schedule as `prevSchedule`. `rescheduleFromDate` stays
     informational only.
4. Full TDD: add/extend `courses.test.js`, `scheduler.test.js`, and reschedule
   cases in `chat.test.js`. All existing tests must still pass.

### WP-C — Frontend: multi-course management UX (depends on WP-B)
- **New `frontend/src/components/CoursesView.jsx`**: fetches `GET /courses`,
  lists each course (name, module/concept counts, assessment count), a delete
  button (with confirm) calling `DELETE /courses/:id`, and a prominent
  "Add a course" button. Loading/empty/error states. Uses `API_BASE`.
- **`Nav.jsx`**: add a "Courses" link (always available). Keep "My Schedule"
  (when `scheduleReady`) and "Revisit Setup" (when `setupDone`).
- **`App.jsx`**: add a `COURSES` view; wire `onViewCourses`; "Add a course"
  routes to `CREATE`; after a delete that empties/refreshes courses, refresh
  `scheduleReady`/`setupDone` signals appropriately. Adding a 2nd course must
  flow create → review → setup (mode) → generate as today, producing a combined
  schedule.
- Add CSS for the courses list to `index.css` in the existing visual language
  (cards, matching spacing/colors). No new dependencies.

### WP-D — Docs, OSS polish, and minor bug fixes
- **`README.md`** (root, new): what StudyOS is, the real architecture + stack,
  feature overview, quickstart (Docker **and** local dev), required env
  (`GEMINI_API_KEY`, optional `GEMINI_MODEL`), how to run tests, project layout,
  and a note that it's a personal/local single-user tool with no auth. Accurate
  to the real stack only.
- **`CLAUDE.md`**: rewrite to describe the REAL stack, conventions, run/test
  commands, and repo layout. Remove all Next.js/FastAPI/Supabase/Postgres/Redis/
  Resend/Anthropic references.
- **`docs/` reconciliation:** rewrite `docs/API.md` to the real Express endpoints;
  replace `docs/DATABASE.md` with a short "Data model (local JSON files)" doc;
  update `docs/AI_PROMPTS.md` to the real Gemini prompts (parse, supplement,
  setup chat, reschedule) and `docs/FRONTEND.md` to the Vite/React component map;
  either update `docs/PLAN.md` or clearly mark it "historical (superseded)".
  Keep `docs/MARKET.md`, `brd.md`, `dev-flow.md`, and `docs/superpowers/*` as-is.
- **`LICENSE`** (root, new): MIT, author "Kaustubh Pasumarthi", year 2026.
- **Minor bug fixes:** add `.flagged-list` CSS to `index.css` (matches the
  `SupplementUpload` list — simple styled list); remove the dead `scheduleMsg`
  state/branch in `SetupChat.jsx`; add `frontend/.dockerignore`
  (`node_modules`, `dist`).
- Do not commit `.env`. (A real key currently lives in the working tree — it
  must remain gitignored.)

### WP-E — Orchestrator final verification (orchestrator, not an agent team)
- `cd backend && npm test` → all pass.
- `cd frontend && npm test` → all pass.
- `cd frontend && npm run build` → succeeds.
- Review full diff for cleanliness and cross-WP consistency.
- Commit in logical, message-conventioned commits. Confirm `git status` clean
  (except gitignored `.env`/`data/`). Report the exposed key for rotation.

---

## Out of scope (YAGNI — do NOT build)
- Grade tracking, weighted averages (excluded by `brd.md`).
- Email digests / Resend, Redis, cron jobs, background jobs.
- Auth / multi-user / accounts.
- Manual per-topic drag-reschedule UI (chat rescheduler covers this).
- Any database. Storage stays local JSON files.

## Definition of done
All five BRD features work end-to-end locally; multi-course add/list/delete
works; rescheduling and regeneration preserve completed work and never schedule
into the past; both test suites and the frontend build pass; README + accurate
docs + LICENSE exist; no secrets committed; tree clean.
