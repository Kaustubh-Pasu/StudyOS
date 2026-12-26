# DATABASE.md — StudyOS

Load this file when you're touching the SQLite schema, the import of old data,
or anything under `backend/data/`.

---

## Storage overview

StudyOS keeps courses, preferences, the study plan and finished work in one
SQLite database, `studyos.db`, in the data folder (`backend/data/` by default,
overridable with the `DATA_DIR` env var; `/app/data` inside Docker, which is the
`backend_data` named volume). The folder is created on demand and is gitignored.
SQLite comes from Node 24's built-in `node:sqlite` module, so there is nothing to
install. Node labels that module a release candidate; see `docs/DECISIONS.md`.

```
backend/data/
├── studyos.db        # everything below
└── settings.json     # AI provider settings, still a JSON file (see the end)
```

Only `backend/src/db/index.js` requires `node:sqlite`. The rest of the backend
goes through `db/courses.js`, `db/preferences.js`, `db/plan.js` and, for whole
sets of data, `db/backup.js`. The
connection is opened once, with `PRAGMA foreign_keys = ON`, and
`transaction(fn)` runs `fn` atomically (nested calls join the outer one).

---

## Tables

All tables are `STRICT`. Foreign keys cascade on delete.

| Table | Holds |
|---|---|
| `courses` | `id` (slug such as `cs-101-abc123`), `name`, `mode`, `created_at`, `confirmed_at` |
| `modules` | `id` (UUID), `course_id`, `position`, `name` |
| `concepts` | `id` (UUID), `module_id`, `position`, `name`, `difficulty` (1-5) |
| `assessments` | `module_id`, `position`, `type`, `date`, `description` |
| `course_files` | `course_id`, `position`, `name`, `added_at` of each document a course was read from |
| `preferences` | one row (`id = 1`): `available_days` (JSON array of weekday names), `daily_hours` |
| `plan` | work still to do: `concept_id`, `planned_on`, `position` in the day |
| `completions` | finished work: `concept_id`, `planned_on`, `position`, `finished_on` |

```
courses ─< modules ─< concepts ─┬─ plan          (at most one row per concept)
              └─< assessments   └─ completions   (at most one row per concept)
courses ─< course_files
```

- **A concept's ID is permanent.** It is also the task `id` in the API, so a task
  keeps its ID across rebuilds.
- **`plan` and `completions` are separate on purpose.** A rebuild
  (`replacePlan` in `db/plan.js`) deletes and refills `plan` and never writes to
  `completions`, so rescheduling cannot erase finished work. Finishing a task
  (`completeConcept`) inserts the completion, keeping the date and position the
  task was planned for, and removes its `plan` row, in one transaction.
  Finishing twice is a no-op that keeps the first `finished_on`. `reopenConcept` does the
  opposite, and puts the task back on the same date and position.
- **`GET /schedule` joins both tables.** Finished tasks stay on their planned
  date, which keeps the calendar, course progress and the streak intact.
- **Study mode lives on the course** (`courses.mode`: `on-pace`, `ahead` or
  `NULL`). The preferences API still returns it as `courseModes`, assembled in
  `db/preferences.js`.
- **Saving a course's modules matches rows by ID** (`syncModules` in
  `db/courses.js`). Renaming, reordering or moving a concept keeps its plan and
  completion rows; leaving a concept out of the saved list deletes it, and its
  progress with it. Assessments carry no progress, so they are simply replaced.
- **`syncModules` doesn't ask before deleting**, so edits from the student go through
  `saveOutline` in `services/courseEditor.js`. It refuses an out-of-date version, an
  unknown or repeated ID, and any concept or date that is missing without being listed as
  removed. The rules are in `services/outline.js`.
- **An assessment is stored once per module it covers.** The editor shows equal rows as
  one date (`groupDates`) and the save writes it back to each module. A date with no
  module can't be stored.
- **Only the names of files are kept** (`course_files`), never their content. Saving a
  course adds to the list (`addCourseFiles`) and never changes what is there.
- **Deleting a course deletes its progress** (cascade). The delete confirmation
  says so.
- `difficulty` is clamped to an integer 1-5 on save (default 3). A concept takes
  `difficulty * 30` minutes. `assessments.type` is typically `quiz | exam |
  midterm | final | assignment`; `date` is `YYYY-MM-DD` or `NULL` when the
  syllabus didn't give one.
- A module can have no concepts. The editor points it out after an upload.

---

## Schema versions

`PRAGMA user_version` holds the schema version. `MIGRATIONS` in `db/index.js` is
an ordered list; entry *n* upgrades the schema from version *n-1* to *n*. On open,
all pending entries and the version bump run in one transaction, so a failed upgrade
leaves the database as it was. Never edit an entry that has shipped; append a new one.
`upgrade.test.js` checks a frozen copy of version 1 for this. If the database's
version is newer than the app knows, startup stops with a message to update
StudyOS rather than touching the file.

The server opens the database before it starts listening (`backend/src/index.js`),
so a database problem stops startup with `StudyOS cannot start: <reason>` instead
of failing on the first request.

---

## Importing the old JSON files

Earlier versions stored everything as JSON files. When StudyOS starts with no
database, the whole schema is created and `db/importJson.js` reads whatever it finds
in the same transaction. It runs after every migration because it uses the current code:

```
courses/<courseId>.json   preferences.json   schedule.json
```

- The old files are only ever read. They are left in place, untouched.
- If a file can't be read or parsed, or has unusable values, the whole import
  is rolled back, the database is left empty, and startup stops with a message
  naming the file (in Docker the `backend` container exits with code 1). The
  import runs again on the next start. This is deliberate: skipping a
  file could lose a course without anyone noticing.
- To fix the named file under Docker, open a shell on the data volume with
  `docker compose run --rm --no-deps --entrypoint sh backend`, repair or move
  the file in `/app/data`, then `docker compose up` again.
- A missing file is fine. A fresh install imports nothing.
- Course IDs are kept; modules and concepts get new permanent IDs.
- **Finished tasks** in `schedule.json` are matched to concepts by course and
  concept name. If a course repeats a name, every concept with that name counts
  as finished. The old file didn't record when a task was finished, so its
  planned date is used as `finished_on`.
- **Unfinished tasks** become `plan` rows, matched by name in course order.
- Tasks on a date that doesn't exist, or whose course or concept is gone, are
  skipped, and the server logs
  `Import: skipped N scheduled task(s) whose course or concept no longer exists.`
- Progress that earlier reschedules had already erased can't be recovered.
- After the import, the old files are never imported again. **Delete everything** in
  Settings removes them.

---

## The export file

`GET /data/export` returns everything except AI settings as one JSON file.
`services/backupFile.js` builds and checks it, and `db/backup.js` reads and writes
the data.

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
      "files": [{ "name": "syllabus.pdf", "addedAt": "…" }],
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

- `formatVersion` is not the schema version. Raise it only when the file's layout
  changes, and keep reading older versions. A newer one is refused.
- `files` was added without raising `formatVersion`. It is optional: exports without it
  import with an empty list, and older versions of StudyOS ignore it.
- `preferences` is `null` before setup. A concept has `planned`, `finished` or
  neither, never both.
- Course IDs are kept. Module and concept IDs are left out, and importing creates
  new ones.
- The whole file is checked before anything is written. Assessment dates are
  accepted as any text, because a syllabus can say "TBD". Unknown fields are
  ignored.
- Early versions could store a date that doesn't exist, such as `2026-02-30`, from
  a damaged `schedule.json`. Exporting writes the nearest real date in that month.
- **If you change what the database can hold, check that `parseBackup` still
  accepts it.** StudyOS must be able to import its own exports.

---

## Deleting everything

`DELETE /data` works in this order:

1. Empties every table in one transaction. The database file and its schema
   version stay, so the next start doesn't import old JSON files again.
2. Runs `VACUUM`. Without it, deleted text stays readable inside the file.
3. Removes `settings.json` first, because it holds the API keys, then the old
   `preferences.json`, `schedule.json` and `courses/*.json`, and any `.tmp` files of
   these. One file that can't be removed doesn't stop the others. Any other file in
   the folder is left alone (`lib/dataFiles.js`).

---

## Backing up

Use **Export** in Settings. To keep a copy of the database itself, copy its one
file. To copy it out of Docker, stop the backend first
so no write is half-finished (see the README for the commands). Locally, stop
the backend and copy `backend/data/studyos.db`.

---

## `settings.json`

The AI provider in use, and what the user entered for each provider. Read and
written through `backend/src/lib/settings.js`.

```json
{
  "provider": "ollama",
  "providers": {
    "gemini": { "apiKey": "…", "model": "…" },
    "ollama": { "baseUrl": "http://192.168.1.20:11434", "model": "…" }
  }
}
```

- Only values that differ from the default or the environment are stored.
- API keys are stored as plain text. They are never sent to the frontend.
- A key is only used with the server it was saved for. Saving a different host
  removes it.
- The older format, `{ "geminiApiKey", "model" }`, is read as Gemini settings
  and converted on the next save.
- `settings.json` is the only data file written outside the database. Each write
  goes to `settings.json.tmp` and is then renamed into place, so a crash can't
  leave a half-written file.
