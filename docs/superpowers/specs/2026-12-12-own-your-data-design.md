# Own your data (Phase 3) — Design

**Date:** 2026-12-12
**Status:** Approved

Items marked **(call)** were decided by the author, not requested. Correct any
of them before implementation.

---

## Intent

StudyOS keeps everything on the student's computer. That only means something if
the student can see what is stored, take a copy, restore it and wipe it, without
using a terminal.

## Goals

A "Your data" section in Settings where a student can:

- see what is stored and where;
- export it to one file;
- import a file, either **replacing everything** or **adding courses** from it
  (the user asked for both);
- delete everything.

## Non-goals

- Automatic or scheduled backups, cloud sync, encrypted exports.
- Undo after a delete or a replace. Exporting first is the way back.
- Merging two versions of the same course.
- Exporting AI settings.
- Moving `settings.json` into the database.

## Anti-goals

- An API key in an export, a response or a log.
- A failed import that leaves data half changed.
- StudyOS refusing a file it exported itself.
- Deleted data coming back on the next start.

## Constraints

- Builds on Phase 1, now merged into `main` (PR #3).
- Import uses the same `isValidCourseId` check as `db/importJson.js`.
- No schema change is needed.
- There is no login, so the routes must not be callable by other websites.
- `CLAUDE.md` conventions apply.

---

## Approaches

### Export format

| | Approach | Trade-off |
|---|---|---|
| **A (chosen, call)** | One versioned JSON file | Readable, and can hold a single course to add. Needs its own validation |
| B | A copy of `studyos.db` | Exact, but unreadable, and opening a database someone else sent is riskier to check |
| C | A zip with both | Two sources of truth in one file |

### Import

| | Approach | Trade-off |
|---|---|---|
| 1 | Replace everything | Simple; can't take a single course |
| 2 | Add courses | Can't restore hours or the exact plan |
| **3 (chosen by the user)** | Both | One more choice on screen |

### Deleting

| | Approach | Trade-off |
|---|---|---|
| **1 (chosen, call)** | Empty the tables, compact the file, remove the JSON files | The empty database file stays |
| 2 | Delete `studyos.db` | The next start would treat it as a new install and import any old JSON files left behind |

---

## What the student sees

```
Your data
──────────────────────────────────────────────────────────
Stored on this computer: 3 courses, 84 concepts, 31 finished
  studyos.db      courses, plan, progress, hours   120 KB
  settings.json   AI provider and API keys           1 KB
Folder: /Users/sam/StudyOS/backend/data           [Copy]

Export      Save a copy of your courses, plan and        [Export]
            progress. API keys are not included.
Import      Restore a copy, or add courses from one.  [Choose file]
Delete      Remove everything StudyOS has stored.  [Delete everything]
```

After choosing a file:

```
studyos-2026-12-12.json · exported Dec 12 · 4 courses

(•) Add courses to what I have
      [x] BIO 110
      [ ] CS 101       You already have a course with this name
      [-] MATH 200     Already here
    [ ] Include finished work (choose this if the file is yours)
    Your study days and hours stay the same.
    Your plan is rebuilt from today.

( ) Replace everything
    Your 3 courses, plan, progress and study hours are replaced
    by the 4 courses in this file.     [Export current data first]

                                      [Cancel]  [Add 1 course]
```

Confirmations are panels in the page, never browser dialogs. Delete asks the
student to type `delete`, and offers an export first.

**With no courses stored, the choice starts on "Replace everything"** (decided by
the coordinating session while the user was away; not yet confirmed by the
user). Restoring your own backup is the likeliest reason to import then, and
"Add courses" would leave out study hours and finished work. With courses stored
it starts on "Add courses". Both options are always visible. Because the file
may be a classmate's, the Replace text says that it brings in the file's finished
work and study hours, and that "Add courses" leaves those out.

### Where the files live

- **Local run:** the full folder path, with a copy button.
- **Docker:** the path is inside the container, so showing it alone would
  mislead. The screen says the data is in Docker's `backend_data` volume, can't
  be opened in Finder or File Explorer, and that Export is the way to get a copy.
  It also says that `docker compose down -v` deletes the data.
- The backend knows which case applies from an environment variable set in its
  Dockerfile, beside `HOST`.

---

## Export file

```json
{
  "app": "studyos",
  "formatVersion": 1,
  "exportedAt": "2026-12-12T22:40:00.000Z",
  "preferences": { "availableDays": ["Monday"], "dailyHours": 2 },
  "courses": [
    {
      "id": "cs-101-abc123", "name": "CS 101", "mode": "ahead",
      "createdAt": "…", "confirmedAt": "…",
      "modules": [
        {
          "name": "Recursion",
          "assessments": [{ "type": "exam", "date": "2027-02-10", "description": "" }],
          "concepts": [
            { "name": "Base cases", "difficulty": 2,
              "finished": { "plannedOn": "2026-12-10", "position": 0, "finishedOn": "2026-12-11" } },
            { "name": "Call stack", "difficulty": 3,
              "planned": { "date": "2026-12-14", "position": 0 } }
          ]
        }
      ]
    }
  ]
}
```

- `formatVersion` is separate from the database's schema version, so a schema
  change doesn't make old exports unreadable. A newer format is refused with a
  message to update StudyOS.
- Finished and planned dates sit on the concept they belong to. Module and
  concept IDs are left out; import creates new ones. Nothing outside the
  database refers to them.
- The file contains progress and study hours. The export text says so, so a
  student knows before sharing it.
- The name is `studyos-YYYY-MM-DD.json`, using the browser's date.

---

## Import rules

Every import:

1. The whole file is checked before anything is written. An error names the
   course and the problem.
2. The student sees a summary and chooses. Nothing has changed yet.
3. The change is one transaction. If anything fails, the data stays as it was.

The check covers format and version, course IDs (valid and not repeated),
names, difficulty 1–5, study mode, hours, and real `YYYY-MM-DD` dates for planned
and finished work. A concept can't be both planned and finished. Assessment text
is accepted as stored, because a syllabus date can be free text. Unknown fields
are ignored. Files over 10 MB are refused **(call)**.

### Replace everything

- Courses, study days and hours, the plan and finished work all come from the
  file. If it has no preferences, none are kept.
- The plan is restored exactly as exported, not rebuilt. If the file is old, the
  existing warning and Reschedule button handle missed days.
- AI settings are not touched.

### Add courses (all calls)

| Question | Rule |
|---|---|
| Same course ID | "Already here": can't be selected, and yours is never changed |
| Same name, different ID | Allowed, but unticked, with a note |
| Study days and hours | Yours are kept; the file's are ignored |
| Study mode (on pace / ahead) | Comes with the course |
| Finished work | Left out unless "Include finished work" is ticked, so a classmate's progress never counts as yours |
| Existing finished work | Never changed |
| Planned dates in the file | Ignored |
| Replanning | All unfinished work is replanned from today in the same transaction, so missed days move forward |
| No study days set yet | The courses are added without a plan, and the screen links to setup |

To go back to a file's version of a course that is "already here", delete the
course first and then add it.

---

## Delete everything

In order:

1. Empty every table in one transaction. The schema version stays, so the next
   start doesn't run the old JSON import.
2. Compact the file with `VACUUM`. SQLite otherwise leaves deleted text readable
   inside the file (checked with a small script on Node 26).
3. Remove `settings.json`, its `.tmp` file, and the old `courses/*.json`,
   `preferences.json` and `schedule.json`. Any other file in the folder is left
   alone.

If a file can't be removed, the response names it. Running it again is safe.
Afterwards the theme returns to System and the app opens on the create screen.

The screen says what it can't delete: API keys set in `.env`, and exports
already downloaded.

---

## API

| Route | Does |
|---|---|
| `GET /data` | Counts, files with sizes, folder, whether this is Docker, and whether keys come from the environment (never the keys) |
| `GET /data/export` | The export file |
| `POST /data/import/preview` | Checks a file and returns its summary. Writes nothing |
| `POST /data/import` | `{ mode: "replace" \| "add", file, courseIds, includeFinished, today }`. `courseIds` and `includeFinished` apply to `add` only |
| `DELETE /data` | Deletes everything |

- The import checks the file again; it doesn't rely on the preview.
- Imports only accept `application/json`, and deleting uses `DELETE`. Browsers
  ask permission before sending either from another site, and the existing CORS
  setting refuses.
- **(added after approval, decided by the coordinating session while the user was
  away)** The whole backend refuses, with a 403, any request whose `Host` isn't
  `localhost`, `127.0.0.1` or `[::1]` (any port). A malicious site can point its
  own domain at `127.0.0.1` (DNS rebinding); the browser then sees the backend as
  part of that site, so CORS doesn't stop it reading or deleting data. The README
  also supports running on a private server, so `ALLOWED_HOSTS` can list extra
  exact host names, separated by commas. It is empty by default and has no
  wildcards.
- The app-wide JSON limit is 100 KB, so this router gets its own parser, mounted
  before the app-wide one. Files that are too big or aren't JSON still return
  `{ "error": "…" }`.

## Structure

```
backend/src/
├── db/backup.js           # read everything; replace everything; add courses; empty the tables
├── services/backupFile.js # pure: builds the export, checks and summarises a file
├── services/ownData.js    # add + replan, delete everything, describe storage
└── routes/data.js
frontend/src/components/
├── DataSettings.jsx       # the Settings section
├── ImportPanel.jsx
└── DeleteDataPanel.jsx
```

`db/backup.js` reuses `createCourse` and `savePreferences`.

## Testing

Tests are written first.

- Export, delete everything, then replace: courses, hours, plan and finished work
  match the original.
- An export made with saved API keys contains none of them.
- A bad value in the last course leaves the database unchanged, for both modes.
- A newer format, a repeated ID and a concept both planned and finished are
  refused.
- Add: an existing course is untouched, hours are kept, finished work is left
  out unless ticked, and existing finished work survives the replan.
- Add with no study days set: the courses are saved without a plan.
- Delete, then restart with old JSON files present beforehand: nothing comes
  back, and the database file no longer contains a deleted course name.
- A file larger than 100 KB imports.
- Frontend: the choices above, the typed confirmation, and errors.

**Manual:** the full round trip in a browser, locally and in Docker.

## Docs to update

`README.md` (backup section), `brd.md`, and `docs/` API, DATABASE, DECISIONS,
ERRORS and FRONTEND.

## Known limits

- If a syllabus is being read by the AI while everything is deleted, that course
  is saved when the AI answers.
- `Delete` on a single course still uses a browser dialog. Changing it is
  outside this phase.

## Left to the builder

Exact wording, CSS, helper names and the environment variable's name.
