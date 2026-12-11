# Trustworthy Scheduling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rescheduling never loses finished work, and a plan that can't fit its work says so.

**Architecture:** Data moves from JSON files to one SQLite file. Finished work has its own table that a rebuild never writes to. A pure scheduler places work and finds what misses an assessment; a small planner service connects it to the database; routes only handle HTTP.

**Tech Stack:** Node 24 (`node:sqlite`), Express 4, React 18, Jest 29, Vitest 3, Docker Compose, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-11-trustworthy-scheduling-design.md`

## Global Constraints

- Node 24+. No new npm dependencies. Plain JavaScript: CommonJS in the backend, JSX in the frontend.
- Only `backend/src/db/index.js` requires `node:sqlite`.
- Database file: `studyos.db` inside `dataDir()`. `settings.json` stays a JSON file.
- `services/scheduler.js` is pure: no I/O, no clock, no randomness.
- Dates are `YYYY-MM-DD` strings. Date arithmetic must not depend on the server's timezone.
- A concept takes `difficulty * 30` minutes. "Ahead" aims for 7 days before an assessment. Suggested hours rise in 0.5 steps, up to 12.
- Error responses are `{ "error": "message" }`.
- Frontend requests use `API_BASE`.
- Work in `/Users/kp/orca/workspaces/StudyOS/Phase-1-Trustworthy`. Never use bare `git stash`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A task is finished from a tab opened before a reschedule.** The task may have moved to another day; it must still be marked done. (Task 5)
2. **"Done" is clicked twice.** Both requests succeed and one completion is stored. (Task 2)
3. **The AI returns an impossible date such as `2026-02-30` or `TBD`.** It counts as undated; nothing crashes. (Task 4)
4. **Everything is finished, then the student reschedules.** Finished work still shows, not "No study plan yet". (Task 5)
5. **Two modules in a course share a name.** Adding supplemental material fills only the empty one. (Task 5)

## Files

| File | Responsibility |
|---|---|
| `backend/src/db/index.js` | Open the database, schema versions, transactions |
| `backend/src/db/importJson.js` | One-time import of the old JSON files |
| `backend/src/db/courses.js` | Courses, modules, concepts, assessments |
| `backend/src/db/preferences.js` | Study days, hours, course modes |
| `backend/src/db/plan.js` | Planned and finished work |
| `backend/src/lib/dates.js` | Pure date-string helpers |
| `backend/src/lib/today.js` | The student's date from a request |
| `backend/src/lib/errors.js` | `RequestError` |
| `backend/src/services/scheduler.js` | Placing work, missed work, suggested fix |
| `backend/src/services/planner.js` | Load, schedule, save |
| `frontend/src/lib/today.js` | The browser's local date |
| `frontend/src/lib/warnings.js` | Warning text |
| `frontend/src/components/PlanWarning.jsx` | Warning banner |

**Order:** Tasks 1–4 don't overlap the AI provider branch. Task 5 starts only after that branch is merged into `main`.

---

### Task 1: Database, courses and preferences

**Files:**
- Create: `backend/src/db/index.js`, `backend/src/db/courses.js`, `backend/src/db/preferences.js`
- Modify: `backend/src/lib/paths.js` (add `databasePath()`), `backend/package.json` and `frontend/package.json` (`"engines": { "node": ">=24" }`)
- Test: `backend/src/__tests__/db.test.js`

**Interfaces — Produces:**

```js
// db/index.js
getDb()            // → DatabaseSync; opens on first use, creates the folder, applies schema versions
closeDb()          // closes and forgets the connection (tests use this)
transaction(fn)    // → fn's result; rolls back if fn throws; runs fn directly when already inside one

// db/courses.js
createCourse({ id, name, createdAt, confirmedAt?, modules })  // → Course
listCourses()                                   // → Course[] ordered by id
getCourse(id)                                   // → Course | null
updateModules(id, modules, { confirmedAt } = {}) // → Course
deleteCourse(id)                                // → boolean

// db/preferences.js
getPreferences()       // → { availableDays, dailyHours, courseModes } | null
savePreferences(prefs) // same shape; modes for unknown courses are ignored, unnamed courses keep theirs
```

`Course` is today's JSON shape plus IDs: `{ id, name, createdAt, confirmedAt?, mode, modules: [{ id, name, concepts: [{ id, name, difficulty }], assessmentDates: [{ type, date, description }] }] }`. `mode` is `'on-pace' | 'ahead' | null`.

Schema version 1:

```sql
CREATE TABLE courses (id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT,
  created_at TEXT, confirmed_at TEXT) STRICT;
CREATE TABLE modules (id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, name TEXT NOT NULL) STRICT;
CREATE TABLE concepts (id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, name TEXT NOT NULL, difficulty INTEGER NOT NULL) STRICT;
CREATE TABLE assessments (id INTEGER PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, type TEXT, date TEXT, description TEXT) STRICT;
CREATE TABLE preferences (id INTEGER PRIMARY KEY CHECK (id = 1),
  available_days TEXT NOT NULL, daily_hours REAL NOT NULL) STRICT;
CREATE TABLE plan (concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
  planned_on TEXT NOT NULL, position INTEGER NOT NULL) STRICT;
CREATE TABLE completions (concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
  planned_on TEXT NOT NULL, position INTEGER NOT NULL, finished_on TEXT NOT NULL) STRICT;
```

- [ ] **Step 1: Write failing tests** in `db.test.js`, using a temporary `DATA_DIR` and `closeDb()` plus deleting the folder after each test:
  - `creates the schema at version 1` — `PRAGMA user_version` is 1 and reopening keeps saved data.
  - `refuses a database from a newer version` — with `user_version = 99`, `getDb()` throws `/newer version of StudyOS/`.
  - `rolls back a failed transaction` — create a course then throw inside `transaction`; `listCourses()` equals `[]`.
  - `gives every module and concept an id and returns them in order`.
  - `keeps concept ids when concepts are renamed and reordered` — pass the returned modules back through `updateModules`.
  - `removes concepts left out of updateModules and adds new ones`.
  - `gives a new id to an unknown, foreign or repeated concept id` — another course's concept is unchanged.
  - `deleting a course removes its modules and concepts` — count rows directly; a second delete returns `false`.
  - `defaults a missing difficulty to 3 and rounds and clamps others to 1–5`.
  - `merges course modes and ignores unknown courses`; `getPreferences()` is `null` before the first save.
- [ ] **Step 2:** Run `cd backend && npm install && npx jest db.test` — expected: FAIL, cannot find `../db`.
- [ ] **Step 3: Implement** the three modules. IDs come from `crypto.randomUUID()`. Each schema version runs in one transaction that also sets `user_version`. `updateModules` updates surviving rows in place, because delete-and-reinsert would cascade to completions.
- [ ] **Step 4:** Run `npm test` — expected: PASS, including all existing tests.
- [ ] **Step 5:** Commit the files above with the spec and this plan: `feat(backend): add SQLite storage for courses and preferences`.

---

### Task 2: Planned and finished work

**Files:**
- Create: `backend/src/db/plan.js`
- Test: `backend/src/__tests__/plan.test.js`

**Interfaces:**
- Consumes: `transaction`, `getDb`, `createCourse`, `updateModules`, `deleteCourse`.
- Produces:

```js
getPlan()                         // → [{ conceptId, date, position }]
replacePlan(entries)              // same shape; replaces all rows in plan only
getFinished()                     // → [{ conceptId, difficulty, finishedOn }]
completeConcept(conceptId, today) // → boolean; false if neither planned nor finished
getSchedule()                     // → { [date]: Task[] } | null when nothing is planned or finished
```

`Task` is `{ id, conceptName, courseName, courseId, difficulty, completed }`, where `id` is the concept ID. Tasks in a day are ordered by position, and finished tasks appear on their planned date.

- [ ] **Step 1: Write failing tests:**
  - `keeps finished work through two plan replacements` — finish a concept, call `replacePlan` twice without it; `getSchedule()` still shows it with `completed: true` on its original date.
  - `finishing twice succeeds and stores one completion` — the first `finishedOn` is kept.
  - `returns false for an unknown concept`.
  - `keeps progress when a concept is renamed` — the new name is shown, still completed.
  - `removes progress when its concept or course is deleted`.
  - `leaves the old plan in place when replacing fails` — an entry with an unknown concept throws; `getPlan()` is unchanged.
  - `returns null when nothing is planned or finished`.
- [ ] **Step 2:** Run `npx jest plan.test` — expected: FAIL, cannot find `../db/plan`.
- [ ] **Step 3: Implement** `plan.js`. `completeConcept` copies the planned date and position into `completions` and deletes the plan row in one transaction.
- [ ] **Step 4:** Run `npm test` — expected: PASS.
- [ ] **Step 5:** Commit: `feat(backend): store finished work separately from the plan`.

---

### Task 3: Import existing data

**Files:**
- Create: `backend/src/db/importJson.js`
- Modify: `backend/src/db/index.js`
- Test: `backend/src/__tests__/importJson.test.js`

**Interfaces:**
- Consumes: storage functions from Tasks 1 and 2; `coursesDir`, `prefsFilePath`, `schedulePath`.
- Produces: `importJson()`, called by `getDb()` inside the transaction that creates version 1, so the import happens once or not at all.

- [ ] **Step 1: Write failing tests** that write old-format files, then call `getDb()`:
  - `imports courses, preferences, planned and finished work` — `finishedOn` equals the old planned date.
  - `marks every concept with a repeated name finished`.
  - `leaves the original files unchanged` — compare contents before and after.
  - `does not import again on the next start` — delete the course, `closeDb()`, reopen; it stays deleted.
  - `names an unreadable file and imports nothing` — with `courses/bad.json` containing `{`, `getDb()` throws `/bad\.json/`. After fixing the file, the next `getDb()` imports everything.
  - `starts empty when there are no old files`.
  - `skips schedule tasks whose concept no longer exists` and logs how many.
- [ ] **Step 2:** Run `npx jest importJson` — expected: FAIL, courses are empty.
- [ ] **Step 3: Implement.** Match tasks by `courseId` and `conceptName`. Give unfinished duplicates to same-named concepts in order. Finished wins if a name is both. `getDb()` must not keep a connection whose setup failed.
- [ ] **Step 4:** Run `npm test` — expected: PASS.
- [ ] **Step 5:** Commit: `feat(backend): import existing JSON data into SQLite`.

---

### Task 4: Scheduler

**Files:**
- Create: `backend/src/lib/dates.js`
- Modify: `backend/src/services/scheduler.js` (add the new functions; `generateSchedule` stays until Task 5)
- Test: `backend/src/__tests__/planning.test.js`

**Interfaces — Produces:**

```js
// lib/dates.js
isValidDate(value)      // → boolean; true only for a real YYYY-MM-DD date
addDays(dateStr, n)     // → dateStr
weekdayName(dateStr)    // → 'Monday' …
toLocalDate(date)       // → dateStr from a Date's local parts

// services/scheduler.js — input = { courses, prefs, today, finishedIds: Set, minutesDoneToday }
conceptMinutes(difficulty)  // → number
buildPlan(input)            // → [{ conceptId, date, position }]
findMissed({ courses, finishedIds, plan, today })
  // → [{ courseId, courseName, type, date, description, conceptCount }] by date; omits zero counts
suggestFix(input)
  // → { action: 'reschedule' } | { action: 'increase_hours', dailyHours } | { action: 'reduce_work' }
```

Rules the signatures don't show:
- **Order on day D:** the deadline is the module's earliest valid assessment date after D, minus 7 days when the course mode is `ahead`. Sort by deadline (none last), module position, difficulty (hardest first), course order, then concept position. Re-sort only when a day passes an assessment date, so large plans stay fast.
- **Filling a day:** start from `minutesDoneToday` on today and 0 otherwise. Stop at the first concept that doesn't fit, unless the day is still at 0 minutes.
- **Missed:** for each assessment after `today`, count the module's unfinished concepts with no plan date in `[today, assessment date)`.
- **Ahead fallback:** if the plan with "ahead" has a higher total missed count than the plan without it, return the plan without it.
- **Fix:** `reschedule` if `buildPlan` at current hours misses nothing. Otherwise try each multiple of 0.5 above the current hours, up to 12, and return the first that misses nothing. Otherwise `reduce_work`.
- No available days gives an empty plan.

- [ ] **Step 1: Write failing tests.** Unless stated, `today` is `2026-07-06` (a Monday), every day is available, hours are 2, and concepts have difficulty 4 (120 minutes):
  - `places every concept, even far past the exam` — 200 concepts, exam `2026-07-10`: 200 entries, `conceptCount` 196, fix `reduce_work`.
  - `suggests hours that really fit the work` — 10 difficulty-2 concepts, exam `2026-07-10`: 2 missed, fix `{ action: 'increase_hours', dailyHours: 3 }`. Rebuilding at 3 hours misses none.
  - `suggests rescheduling when current hours are enough` — a plan with one concept dated `2026-07-03`: 1 missed, fix `reschedule`.
  - `does not let missed work delay another exam` — A has 3 concepts, exam `2026-07-08`; B has 1 concept, exam `2026-07-09`: B is on `2026-07-08`, A's last is on `2026-07-09`.
  - `ahead moves a course earlier` — one concept each, A exam `2026-07-20`, B exam `2026-07-15`: B is first when both are on-pace, A is first when A is ahead.
  - `ahead never causes a missed assessment` — A is ahead with 2 concepts, exam `2026-07-12`; B has 2 concepts, exam `2026-07-08`: nothing is missed.
  - `counts work already finished today` — `minutesDoneToday: 120`: the first entry is `2026-07-07`.
  - `gives an oversized concept its own day` — 1 hour a day, 2 concepts: one on each of 2 days.
  - `treats impossible dates as undated` — `2026-02-30`, `TBD` and `null`: everything is placed, nothing is missed.
  - `skips finished concepts and unavailable days`; `returns an empty plan with no available days`.
  - `gives the same plan for the same input`.
  - `addDays` crosses month, year and US daylight-saving changes correctly.
- [ ] **Step 2:** Run `npx jest planning` — expected: FAIL, `buildPlan is not a function`.
- [ ] **Step 3: Implement** `dates.js` (use UTC arithmetic for `addDays` and `weekdayName`) and the scheduler functions.
- [ ] **Step 4:** Run `npm test`, then `TZ=Pacific/Auckland npx jest planning` — expected: both PASS.
- [ ] **Step 5:** Commit: `feat(backend): schedule around deadlines and report work that won't fit`.

---

### Task 5: Move the routes to the database

**Requires:** the AI provider branch merged into `main`. Then run `git fetch && git merge main` here and confirm the merged tests pass before changing anything. If it isn't merged, stop and tell the user.

**Files:**
- Create: `backend/src/lib/errors.js`, `backend/src/lib/today.js`, `backend/src/services/planner.js`
- Modify: `backend/src/routes/{schedule,courses,chat,upload,preferences}.js`, `backend/src/index.js`, `backend/src/services/ai.js` ("ahead" wording only), `backend/src/services/scheduler.js` (remove `generateSchedule`, `nearestDeadline`, `toDateStr`)
- Test: create `backend/src/__tests__/{planner,startup}.test.js`; move the schedule, courses, chat and upload tests from JSON fixtures to the database functions. Delete tests of `generateSchedule` that Task 4 replaces.

**Interfaces:**
- Consumes: everything from Tasks 1–4.
- Produces:

```js
class RequestError extends Error // { status: 400, message }
resolveToday(value)   // → dateStr; undefined → server's local date; invalid → RequestError
rebuildPlan(today)    // → { taskCount, daysCount, warnings }; one transaction
getWarnings(today)    // → { assessments, fix }; checks the saved plan; fix is null when nothing is missed
```

`rebuildPlan` throws `RequestError` with today's messages when preferences or courses are missing, and `Choose at least one study day.` when there are no available days.

HTTP changes:

| Route | Change |
|---|---|
| `GET /schedule/warnings?today=` | New; returns `getWarnings` |
| `POST /schedule/generate` | Accepts `today`; adds `warnings` |
| `PATCH /schedule/complete` | Accepts `today`; `date` is still required but the task is found by ID alone |
| `GET /courses?today=`, `DELETE /courses/:id?today=` | Use that date |
| `POST /chat` | Accepts `today`; a reschedule adds `warnings` beside `diff` |

- [ ] **Step 1: Write failing tests:**
  - Planner: `progress survives two rebuilds`; `adding a second course keeps the first course's progress`; `a failed rebuild leaves the old plan`.
  - Schedule: `starts on the date the browser sends`; `rejects today=2026-02-30 with 400` without changing the plan; `marks a task done after it moved to another day`; `still returns finished work when everything is finished and the plan is rebuilt`; `warnings match the spec's JSON shape`.
  - Courses: `deletes a course and replans the rest`; `deletes a course even when no plan can be built`, such as with no preferences.
  - Chat: `keeps a task finished while the AI was answering` — the mocked AI call completes a task before it resolves; `rejects an invalid today before calling the AI`.
  - Upload: `renaming concepts on confirm keeps their ids`; `supplement fills only the empty module when two share a name`; `keeps edits made while the AI was answering`.
  - Startup: start `src/index.js` as a child process with an unreadable course file: it exits with code 1 and stderr names the file. With an empty folder, `/health` returns 200.
- [ ] **Step 2:** Run `npm test` — expected: the new tests FAIL.
- [ ] **Step 3: Implement** `errors.js`, `today.js`, `planner.js` and the route changes. `chat.js` saves preferences and rebuilds in one transaction. Routes that wait on the AI read what they change after the answer arrives. `index.js` calls `getDb()` before listening, and prints the message and exits with code 1 if it throws.
- [ ] **Step 4:** In `ai.js`, describe "ahead" in the setup prompt as `"ahead" (aim to finish each module a week before its assessment)`.
- [ ] **Step 5:** Run `npm test` — expected: PASS. Run `grep -rnE "schedulePath|prefsFilePath|coursesDir|toISOString\(\)\.split" src --include=*.js --exclude-dir=__tests__` — expected: matches only in `lib/paths.js` and `db/importJson.js`.
- [ ] **Step 6:** Commit: `feat(backend): move routes to SQLite and report plan warnings`.

---

### Task 6: Show warnings and send the local date

**Files:**
- Create: `frontend/src/lib/today.js`, `frontend/src/lib/warnings.js`, `frontend/src/components/PlanWarning.jsx`
- Modify: `frontend/src/components/{Dashboard,ScheduleView,RescheduleModal,CoursesView,SetupChat,Sidebar}.jsx`, `frontend/src/App.jsx`, `frontend/src/index.css`
- Test: `frontend/src/lib/{today,warnings}.test.js`, `frontend/src/components/{PlanWarning,Dashboard,RescheduleModal}.test.jsx`

**Interfaces:**
- Consumes: the HTTP routes from Task 5.
- Produces: `localToday()` → dateStr; `warningLines(warnings)` → `{ items: string[], advice: string } | null`; `<PlanWarning warnings onReschedule? />`, which renders nothing for `null`.

Text:

| Case | Item | Advice |
|---|---|---|
| `reschedule` | `3 concepts aren't planned before your CS 101 exam Jul 10.` | `Reschedule to fit them in.` |
| `increase_hours` | `12 concepts won't fit before your CS 101 exam Jul 10.` | `3.5 h/day would cover them.` |
| `reduce_work` | as above | `Adding hours alone won't fit them all. Add study days or focus on the most important concepts.` |

For one concept: `1 concept isn't planned…` and `1 concept won't fit…`.

- [ ] **Step 1: Write failing tests:**
  - `localToday uses the local date` — `TZ=America/New_York`, clock at `2026-07-07T01:00:00Z`: `2026-07-06`.
  - `warningLines` returns the exact text above for each case, singular and plural, and one item per assessment. It returns `null` when `assessments` is empty.
  - Dashboard: `shows the warning and opens the reschedule window from it`; `still shows the plan when warnings fail to load`; `refreshes the warning after a task is finished`; `sends the local date when finishing a task`.
  - Reschedule window: `shows the warning after the plan changes`; its request includes `today`.
- [ ] **Step 2:** Run `cd frontend && npm install && npm test` — expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Send `today` on every request listed in Task 5. The banner uses `role="status"` and the existing warning colors. Change the delete confirmation to: `Delete "<name>"? This also deletes its tasks and your progress in it.`
- [ ] **Step 4:** Run `npm test && npm run build` — expected: PASS and a clean build.
- [ ] **Step 5:** Commit: `feat(frontend): warn when work won't fit before an assessment`.

---

### Task 7: Docker, Node 24 and CI

**Files:**
- Create: `.github/workflows/ci.yml`
- Modify: `backend/Dockerfile`, `frontend/Dockerfile` (`node:24-alpine`), `docker-compose.yml`

- [ ] **Step 1:** Publish ports as `"127.0.0.1:3001:3001"` and `"127.0.0.1:3000:80"`. Keep the AI branch's other Compose changes.
- [ ] **Step 2:** Write `ci.yml` for pull requests and pushes to `main`, with `permissions: contents: read` and Node 24: a backend job (`npm ci`, `npm test`), a frontend job (`npm ci`, `npm test`, `npm run build`), and a Docker job (`docker compose build`).
- [ ] **Step 3:** Run `docker compose -p studyos-phase1 up --build -d`, so the user's `studyos` volume isn't touched. If ports 3000 or 3001 are in use, stop and ask.
- [ ] **Step 4:** Check that `curl -s localhost:3001/health` returns `{"ok":true}`, `curl -sI localhost:3000` returns 200, and `docker compose -p studyos-phase1 ps` shows both ports on `127.0.0.1`.
- [ ] **Step 5:** Run `docker compose -p studyos-phase1 down -v`, which removes only the test project's volume.
- [ ] **Step 6:** Commit: `ci: test on Node 24 and keep Docker ports local`.

---

### Task 8: Docs and a check with real data

**Files:**
- Modify: `CLAUDE.md`, `README.md`, `brd.md`, `docs/{API,DATABASE,DECISIONS,ERRORS,FRONTEND,AI_PROMPTS}.md`

- [ ] **Step 1:** Update the docs to match the code: SQLite, Node 24, the new structure, the `today` field, warnings, "ahead", import, and why SQLite replaced JSON. In `CLAUDE.md`, limit the temp-file-and-rename rule to `settings.json`. State that desktop builds need a newer Electron.
- [ ] **Step 2:** Add the backup command to the README:

```bash
docker compose stop backend
docker compose cp backend:/app/data/studyos.db ./studyos-backup.db
docker compose start backend
```

- [ ] **Step 3:** Run `grep -rnEi "no database|schedule\.json|preferences\.json|node(\.js)? 20" CLAUDE.md README.md brd.md docs/*.md` — expected: only text about the import, plus the historical `docs/PLAN.md`.
- [ ] **Step 4:** Copy the `studyos_backend_data` volume to a temporary folder, mounting the volume read-only. Start the backend on the copy. Compare course, concept and finished-task counts with the JSON files. If the volume is empty, seed old-format files instead and say so.
- [ ] **Step 5:** In a browser on that copy: finish a task, rebuild twice, and check that the dashboard keeps its progress. Lower the hours until the warning appears, then apply its suggested hours and check that it clears. Take screenshots.
- [ ] **Step 6:** Run both test suites and the frontend build — expected: all PASS.
- [ ] **Step 7:** Commit: `docs: describe SQLite storage and plan warnings`.
