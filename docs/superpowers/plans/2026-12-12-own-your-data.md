# Own Your Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A student can see, export, import and delete everything StudyOS stores, from Settings.

**Architecture:** A pure module turns stored data into a versioned JSON export and checks incoming files. `db/backup.js` reads and writes whole sets of data in one transaction. `services/ownData.js` combines them with replanning and file removal; `routes/data.js` only handles HTTP.

**Tech Stack:** Node 24 (`node:sqlite`), Express 4, React 18, Jest 29, Vitest 3, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-12-own-your-data-design.md`

## Global Constraints

- No new npm dependencies and no schema change. CommonJS backend, plain JSX frontend.
- Only `db/index.js` requires `node:sqlite`; SQL stays in `db/`. Paths come from `lib/paths.js`.
- API keys never appear in an export, response or log.
- Error bodies are `{ "error": "message" }`. Callers' mistakes are `RequestError`.
- `app` is `"studyos"`, `formatVersion` is `1`, the size limit is 10 MB.
- Every import is checked in full, then written in one transaction.
- StudyOS must accept any file it exported. The check is therefore no stricter than what the database can hold: names are any text, study mode is text or null, hours are any positive number, assessment fields are text or null.
- No browser dialogs.
- Manual tests use a throwaway `DATA_DIR` and a separate Docker Compose project name.

## Review Focus

1. **A student picks the wrong file (a PDF, or some other JSON).** A clear message; nothing changes. (Tasks 1, 5)
2. **A course is added in another tab after the preview.** The add is refused and the existing course is untouched. (Task 2)
3. **An old course with a free-text assessment date such as "TBD" is exported.** It imports again. (Task 1)
4. **Nothing is stored yet.** Export, replace with an empty file and delete all work. (Tasks 2, 3)
5. **The student picks a second file after an error, or the same file again.** The new choice is read and the old error goes away. (Task 5)

## Files

| File | Responsibility |
|---|---|
| `backend/src/services/backupFile.js` | Pure: build, check and summarise an export |
| `backend/src/db/backup.js` | Read everything, replace everything, add courses, clear |
| `backend/src/lib/dataFiles.js` | List StudyOS's files with sizes; remove the JSON ones |
| `backend/src/services/ownData.js` | Export, preview, import, delete, describe storage |
| `backend/src/routes/data.js` | HTTP, with its own 10 MB JSON parser |
| `frontend/src/lib/api.js` | Adds `requestJSON` and `sendJSON`, moved from `AiProviderSettings.jsx` |
| `frontend/src/lib/exportData.js` | Fetches the export and saves it as a file |
| `frontend/src/components/DataSettings.jsx` | The Settings section |
| `frontend/src/components/ImportPanel.jsx` | Add or replace choices |
| `frontend/src/components/DeleteDataPanel.jsx` | Typed confirmation |

---

### Task 1: The export file

**Files:** Create `backend/src/services/backupFile.js`, `backend/src/__tests__/backupFile.test.js`

**Interfaces — produces:**
- `FORMAT_VERSION = 1`
- `buildBackup({ preferences, courses }, exportedAt) → file`. Courses use the file's shape: modules with `assessments`, and concepts with an optional `planned` `{ date, position }` or `finished` `{ plannedOn, position, finishedOn }`.
- `parseBackup(file) → { exportedAt, preferences | null, courses }`, holding known fields only. Throws `RequestError`.
- `summarizeBackup(backup, existingCourses) → { exportedAt, hasPreferences, courses: [{ id, name, conceptCount, finishedCount, status }] }`, with `status` `new`, `same_name` (ignoring case and outer spaces) or `already_here`.

- [ ] Write failing tests: a built file parses back to the same data; "TBD" and null assessment dates are accepted; unknown fields are dropped; `null`, `[]`, `{}` and `{ app: 'other' }` give "This isn't a StudyOS export."; version 2 gives a message containing "newer version of StudyOS"; refused, with the course named in the error: unsafe ID (`../x`), repeated ID, difficulty 6 or 2.5, `2026-02-30` as a planned date, planned and finished together, negative position, modules missing; hours of 0 and an empty day list are refused; all three statuses.
- [ ] Run `npx jest backupFile` — fails, module not found.
- [ ] Implement; run again — passes.
- [ ] Commit `feat(backend): define and check the export file`.

### Task 2: Reading and writing everything

**Files:** Create `backend/src/db/backup.js`, `backend/src/services/ownData.js`, `backend/src/__tests__/ownData.test.js`. Modify `db/courses.js` (`createCourse` accepts `mode`), `db/plan.js`, `services/planner.js`.

**Interfaces — produces:**
- `db/plan.js`: `addProgress({ planned: [{ conceptId, date, position }], finished: [{ conceptId, plannedOn, position, finishedOn }] })`
- `db/backup.js`: `readEverything() → { preferences, courses }`, `replaceEverything({ preferences, courses })`, `addCourses(courses, { includeFinished })`, `clearEverything()`
- `planner.js`: `rebuildIfPossible(today) → boolean`, also used by `removeCourse`
- `ownData.js`: `exportData(now) → file`, `previewImport(file) → summary`, `importData({ mode, file, courseIds, includeFinished, today }) → { courseCount, planned }`

- [ ] Write failing tests: export → clear → replace gives an identical export; replace drops existing courses and hours and doesn't replan; a failing write in the last course leaves the database unchanged in both modes; add keeps the existing course, its finished work and the hours; add leaves finished work out by default and includes it when asked; add replans from `today`; add without hours returns `planned: false` and saves the course; an ID already here, an ID not in the file, and an empty `courseIds` are refused; an unknown mode is refused; an empty database exports and restores; settings with a key don't reach the export.
- [ ] Run `npx jest ownData` — fails.
- [ ] Implement. `createCourse` returns concepts in file order, so match IDs to the file by position.
- [ ] Run `npm test` — all pass.
- [ ] Commit `feat(backend): export, restore and add courses`.

### Task 3: Delete everything and describe storage

**Files:** Create `backend/src/lib/dataFiles.js`. Modify `services/ownData.js`, `lib/settings.js`, `backend/Dockerfile` (`ENV STUDYOS_IN_DOCKER=1`), `ownData.test.js`.

**Interfaces — produces:**
- `dataFiles.js`: `listDataFiles() → [{ name, bytes }]` (existing ones only; `courses/` is one entry), `removeJsonFiles() → string[]` (names that couldn't be removed)
- `settings.js`: `environmentKeyLabels() → string[]`
- `ownData.js`: `deleteEverything()`, `describeStorage() → { folder, inDocker, files, counts: { courses, concepts, finished }, environmentKeys }`

- [ ] Write failing tests: after delete and reopening with old JSON files present beforehand, there are no courses; `studyos.db` no longer contains a distinctive course name; `settings.json`, its `.tmp`, and the old files are gone and an unrelated `notes.txt` stays; deleting twice works; a file that can't be removed is named in the error; the description has counts, sizes, the folder and the Docker flag, and never the key's value.
- [ ] Run — fails. Implement (empty tables in a transaction, then `VACUUM`, then files). Run — passes.
- [ ] Commit `feat(backend): delete everything and report where data lives`.

### Task 4: Routes

**Files:** Create `backend/src/routes/data.js`, `backend/src/__tests__/data.test.js`. Modify `backend/src/index.js` (mount `/data` before the app-wide parser, after the request log), `startup.test.js`.

**Interfaces — produces:** `GET /data`, `GET /data/export`, `POST /data/import/preview` (body `{ file }`), `POST /data/import`, `DELETE /data`.

- [ ] Write failing tests: each route's success; malformed JSON is 400; over 10 MB is 413 with a message; a `text/plain` body is 400 and changes nothing; an unexpected failure is a 500 that hides the cause; through the real server, a file over 100 KB previews, and a preflight for `DELETE /data` from `http://evil.example` isn't allowed that origin.
- [ ] Run `npx jest data startup` — fails. Implement. Run `npm test` — all pass.
- [ ] Commit `feat(backend): add the data routes`.

### Task 5: Settings screen

**Files:** Create the five frontend files above, with `DataSettings.test.jsx`. Modify `AiProviderSettings.jsx`, `Settings.jsx`, `App.jsx`, `App.test.jsx`, `index.css`.

**Interfaces:**
- `<DataSettings onImported onDeleted onSetup />`; `<ImportPanel fileName file summary currentCourseCount busy onImport onCancel onExport />`; `<DeleteDataPanel busy environmentKeys onDelete onCancel onExport />`
- `downloadExport() → Promise`, saving `studyos-YYYY-MM-DD.json`
- App: `onImported` clears `courseData` and refreshes; `onDeleted` also sets the theme to `system` and opens the create view; `onSetup` is `handleRevisit`.

- [ ] Write failing tests: counts and folder appear; Docker shows the volume text and no copy button; in add mode, new courses start ticked, same-name ones unticked with a note, and already-here ones disabled; finished work starts unticked; the request body for add and for replace; a non-JSON file shows "This isn't a StudyOS export." and sends nothing; choosing another file clears the error; `planned: false` offers "Finish setup"; Delete stays disabled until `delete` is typed; server errors appear; after a delete the app shows the create screen.
- [ ] Run `npx vitest run` — fails. Implement. Run `npm test && npm run build` — passes.
- [ ] Commit `feat(frontend): manage your data from Settings`.

### Task 6: Docs and checks in the real app

- [ ] Update `README.md`, `brd.md` and `docs/` API, DATABASE, DECISIONS, ERRORS, FRONTEND.
- [ ] Browser, throwaway `DATA_DIR`: export, add, replace, delete, restart.
- [ ] Docker, project `studyos-phase3-test`: export, restart, restore, delete; then remove only that project.
- [ ] Review the whole diff; fix what it finds; run all tests again.
- [ ] Commit `docs: explain exporting, importing and deleting data`.
