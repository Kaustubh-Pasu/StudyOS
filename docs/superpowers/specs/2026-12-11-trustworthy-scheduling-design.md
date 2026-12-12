# Trustworthy scheduling (Phase 1) — Design

**Date:** 2026-12-11
**Status:** Waiting for approval

Items marked **(call)** were decided by the author, not requested. Correct any
of them before implementation.

---

## Intent

StudyOS should be open-source software students can rely on. Today a reschedule
erases the record of finished work, and an impossible plan looks like a normal
one.

## Goals

- Rescheduling never loses finished work.
- When work won't fit before an assessment, the student is told what is affected
  and what would fix it.
- "Today" is the student's date, including in Docker.
- "Ahead" changes the plan.
- Existing data is imported automatically, and the original files are kept.

## Non-goals

- Backup, export and import screens, or undoing a course delete (Phase 3).
- Upgrading the desktop app. Its code stays, but see Constraints.
- Moving `settings.json`. The AI provider work is redesigning it.
- Splitting one concept across several days.
- Guessing which earlier modules an exam covers. A module without its own dated
  assessment gets no warning.

## Anti-goals

- A rebuild that can write to finished work.
- Dropping work from the plan without saying so.
- Suggesting hours that would not actually fit the work.

## Constraints

- Node 24 with built-in `node:sqlite`, approved by the user. Node labels it a
  release candidate. It was checked under Jest 29 and in `node:24-alpine`.
- Plain JavaScript (CommonJS). The scheduler stays a pure function.
- The desktop app uses Electron 31, which lacks `node:sqlite`. Desktop builds
  will not work until Electron is upgraded. Mac use is Docker plus the local
  website.

---

## Approaches

### Storing finished work

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | SQLite, with finished work in its own table | Needs a one-time import |
| B | Finished tasks stay in `schedule.json` and are copied on each rebuild | Smallest change, but one mistake loses progress again |
| C | A finished date on each concept in the course file | Saving course edits replaces the concept list |

A separate `progress.json` was proposed first. The user then chose SQLite, which
keeps the same separation.

### SQLite library

| | Approach | Trade-off |
|---|---|---|
| **1 (chosen)** | Node 24, `node:sqlite` | Nothing to install; not yet marked stable |
| 2 | Node 20, `better-sqlite3` | Node 20 support has ended, and the package's current version needs Node 22+ |

### Too much work before an assessment

| | Approach | Trade-off |
|---|---|---|
| **1 (chosen)** | Keep the student's daily hours and warn | The student has to act on the warning |
| 2 | Exceed the daily hours | Some days could be 8 hours long |

---

## Database

One file, `studyos.db`, in the existing data folder. In Docker that is the
existing named volume.

| Table | Holds |
|---|---|
| `courses` | id, name, study mode, created and confirmed times |
| `modules` | id, course, position, name |
| `concepts` | id, module, position, name, difficulty |
| `assessments` | id, module, position, type, date, description |
| `preferences` | one row: available days, daily hours |
| `plan` | concept, planned date, position in the day |
| `completions` | concept, planned date, finished date |

- Every concept gets a permanent ID. It is also the task `id` in the API, so a
  task keeps its ID across rebuilds.
- A rebuild replaces rows in `plan` and never writes to `completions`.
- Marking a task done adds the completion and removes the plan row in one
  transaction.
- Study mode moves from preferences to its course. The preferences API still
  returns `courseModes`.
- Saving concept edits matches by ID. Renaming or reordering keeps progress;
  removing a concept removes its progress.
- Deleting a course deletes its progress. The confirmation message will say so.
- `PRAGMA user_version` stores the schema version. Each upgrade runs in a
  transaction. A database newer than the app stops startup with a clear message.

## Importing existing data

On first start with no database, the app imports `courses/`, `preferences.json`
and `schedule.json` in one transaction, and leaves the files untouched.

- Finished tasks are matched by course and concept name, as they are today. If a
  course repeats a name, all matches are marked finished.
- The old files don't record when a task was finished, so its planned date is
  used.
- **(call)** If a file can't be read, the import is undone and startup stops with
  a message naming the file. Skipping it could lose a course unnoticed.
- Progress erased by earlier reschedules can't be recovered.

---

## Scheduler

### Placing work

For each available day, starting today:

1. Each unfinished concept's deadline is its module's next assessment after that
   day.
2. Concepts are ordered by deadline, then module order, then difficulty.
   Concepts with no deadline go last.
3. Concepts are added until the daily hours are used.

Because deadlines are checked day by day, work that missed an exam moves to that
module's next assessment, or to the end. It no longer pushes back work that can
still be on time. The 90-day cutoff goes away, so every concept is placed.

- A concept longer than the daily hours still gets a day to itself, as today.
  This is the one case where a day exceeds the limit.
- **(call)** Work finished today counts against today's hours, so rescheduling in
  the evening doesn't assign a second full day.
- With no available days, generating returns a 400 asking for at least one.

### "Ahead"

StudyOS stores assessment dates, not class dates, so it can't know when class
covers a module. "Ahead" will mean: aim to finish 7 days before each assessment
**(call)**.

- It moves that course's work earlier relative to other courses. With only one
  course the plan doesn't change, because work is already placed as early as
  possible.
- If aiming early would make more concepts miss an assessment, the plan is built
  without it.
- The setup chat and docs will describe it this way.

### Warning

For each upcoming assessment, count the module's unfinished concepts that are not
planned between today and the day before it. This covers overloaded plans and
missed days.

The suggested fix is found by running the scheduler, not by estimating:

| Result | Message |
|---|---|
| Rebuilding at the current hours fits everything | "Reschedule to fit them in." |
| More hours would fit everything | "3.5 h/day would cover them." |
| 12 h/day still isn't enough **(call)** | "Adding hours alone won't fit them all. Add study days or focus on the most important concepts." |

Hours are tried in half-hour steps. With several affected assessments, the
suggested hours fit all of them.

```
┌──────────────────────────────────────────────────────┐
│ 12 concepts won't fit before your CS 101 exam Jul 10 │
│ 3.5 h/day would cover them.             [Reschedule] │
└──────────────────────────────────────────────────────┘
```

The banner appears on the dashboard, and the same text appears in the reschedule
window after a plan changes.

## Today's date

The browser sends its local date as `today` (`YYYY-MM-DD`) when it generates,
reschedules, completes a task, deletes a course, or loads courses or warnings.
A malformed date returns 400. If it is missing, the server's local date is used.

---

## API

- `GET /schedule` keeps its current shape: planned and finished tasks by date.
  Finished tasks stay on their planned date, so the calendar, course progress
  and existing streak calculation survive a reschedule.
- `GET /schedule/warnings?today=` returns:

```json
{
  "assessments": [
    { "courseId": "…", "courseName": "CS 101", "type": "exam",
      "date": "2026-07-10", "description": "", "conceptCount": 12 }
  ],
  "fix": { "action": "increase_hours", "dailyHours": 3.5 }
}
```

- `fix.action` is `reschedule`, `increase_hours` or `reduce_work`. `fix` is
  `null` when nothing is affected.
- `POST /schedule/generate` and a reschedule through `/chat` also return
  `warnings` in this shape.
- Other routes keep their paths and responses, and accept `today` where listed
  above.

**(call)** Rescheduling forgives missed days: unfinished past tasks move forward,
so those days no longer break the streak.

## Backend structure

```
backend/src/
├── db/
│   ├── index.js         # open, schema versions; only importer of node:sqlite
│   ├── importJson.js    # one-time import of the old files
│   ├── courses.js       # courses, modules, concepts, assessments
│   ├── preferences.js
│   └── plan.js          # plan and completions
├── lib/today.js         # reads and checks the date sent by the browser
└── services/
    ├── scheduler.js     # pure: placing work, finding what misses, hours to fit
    └── planner.js       # loads data, runs the scheduler, saves the plan
```

Routes stop reading and writing data files. Routes that wait on the AI read the
data they change after the answer arrives, so a task finished during the wait is
not lost.

## Docker, Node and CI

- Both Dockerfiles move to `node:24-alpine`, and `engines` requires Node 24+.
- Ports 3000 and 3001 are published on `127.0.0.1` only.
- The README gets a command for copying the database out of Docker.
- GitHub Actions runs backend tests, frontend tests and build, and a Docker build
  on every pull request and push to `main`.

## Testing

Tests are written first. Each reported bug gets a test that fails on the current
code:

- Progress survives two rebuilds in a row.
- "Ahead" changes a two-course plan and never adds missed concepts.
- 200 difficulty-4 concepts at 2 h/day with an exam in 4 days: all are placed and
  the warning is correct.
- The suggested hours, when applied, leave no warning.
- At 9pm Eastern with the server in UTC, the plan starts on the student's today.

Also covered: import (normal, repeated names, unreadable file, second start),
renaming and removing concepts, course deletion, and a failed rebuild leaving the
old plan in place.

**Manual:** run the import on a copy of the existing Docker volume, then finish a
task, reschedule twice and check the dashboard in a browser.

## Order of work

The AI provider branch also changes `chat.js`, `upload.js`,
`docker-compose.yml` and the docs. The database, import and scheduler don't
overlap and come first. Route, Docker and doc changes wait for that branch to
merge, so they are written once.

## Docs to update

`CLAUDE.md` (stack, structure, storage conventions; approved by the user),
`README.md`, `brd.md`, and `docs/` API, DATABASE, DECISIONS, ERRORS, FRONTEND and
AI_PROMPTS.

## Left to the builder

Exact wording, CSS, helper names and column types, as long as the warning names
the course, assessment, date, concept count and fix.
