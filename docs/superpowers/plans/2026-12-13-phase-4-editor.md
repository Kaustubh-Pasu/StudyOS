# Course Editor (Phase 4, PR 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A student can correct a course's name, modules, topics, difficulty and dates at any time, the plan follows, and finished work is never lost by accident.

**Architecture:** One editor screen replaces the review screen and also opens from Courses. It edits a draft in the browser and saves it whole with `PUT /courses/:id/outline`. On the server, a pure module checks the save and `courseEditor.js` stores it and rebuilds the plan in one transaction.

**Tech Stack:** Node 24 (`node:sqlite`, `node:crypto`), Express 4, React 18, Jest 29 + Supertest, Vitest 3 + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-13-phase-4-files-and-editing-design.md`

## Global Constraints

- PR 1 only. No files table, preview route, file names, images, converter or upload limits. `POST /upload/supplement` and its screen keep working.
- No new npm dependencies and no schema change. CommonJS backend, plain JSX frontend, no TypeScript.
- SQL stays in `backend/src/db/`. Caller mistakes are `RequestError`; error bodies are `{ "error": "message" }`.
- Dates are `YYYY-MM-DD`. The browser sends `today`; never read the server clock for it.
- Frontend HTTP goes through `requestJSON` / `sendJSON` in `frontend/src/lib/api.js`. No new browser dialogs (`window.confirm`, `alert`).
- Screens say "topic"; code and the API keep `concept`.
- Manual runs use a throwaway `DATA_DIR` and a separate Docker project name. Never touch the volume `studyos_backend_data`. No real AI calls.
- No pushes or PRs.

## Review Focus

1. **A topic or module name is blank.** Save is blocked and the message says which kind needs a name. (Tasks 1, 4)
2. **An assessment has no type, or an unusual one such as "lab report".** It is shown and saved unchanged. (Tasks 1, 4)
3. **Save is clicked twice.** Only one request is sent. (Task 5)
4. **The server can't be reached while saving.** The draft stays and the error is shown. (Task 5)
5. **The course was deleted in another tab.** Opening or saving it says so and nothing is recreated. (Tasks 2, 5, 6)

---

## Who does what

| Order | Builder A (backend) | Builder B (frontend) |
|---|---|---|
| At the same time | Tasks 1 → 2 → 3 | Tasks 4 → 5 → 6 |
| After both | Task 7, by either one builder | — |

The two columns are independent: B builds against the contract below with a stubbed `fetch`. Inside a column, tasks run in order. Two builders are enough; a third would only wait.

**Builder A owns:** everything under `backend/`.
**Builder B owns:** everything under `frontend/`.
**Task 7 owns:** `README.md`, `brd.md`, `docs/` (except `docs/superpowers/`). Nobody edits these earlier.

Both share one folder and one git index, so:
- stage and commit only your own paths: `git add <paths> && git commit -m "…" -- <paths>`. Never `git add -A`, `git commit -a`, `git stash`, `checkout`, `reset` or `rebase`;
- if git reports `index.lock`, wait and retry; don't delete it;
- a contract change is agreed by both builders and edited here before anyone codes it.

---

## API contract (fixed)

### Course for the editor

Returned by `GET /courses/:id`, `POST /upload`, `POST /upload/supplement`, and as `course` by the save. All fields these routes return today stay, including `flaggedModules` on the two upload routes.

```json
{
  "id": "cs-1", "courseId": "cs-1", "name": "CS 1", "mode": null,
  "createdAt": "2026-07-02T18:00:00.000Z", "confirmedAt": "2026-07-02T18:05:00.000Z",
  "version": "64 hex characters",
  "modules": [
    { "id": "m1", "name": "Arrays", "concepts": [{ "id": "c1", "name": "Sorting", "difficulty": 3 }],
      "assessmentDates": [{ "type": "final", "date": "2027-05-08", "description": "" }] },
    { "id": "m2", "name": "Trees", "concepts": [{ "id": "c2", "name": "Heaps", "difficulty": 4 }],
      "assessmentDates": [{ "type": "final", "date": "2027-05-08", "description": "" }] }
  ],
  "dates": [{ "id": "D1", "type": "final", "date": "2027-05-08", "description": "", "modules": ["m1", "m2"] }],
  "finishedIds": ["c1"]
}
```

- `confirmedAt` is absent until the first save from the editor.
- `type`, `date` and `description` can each be `null`. `date` can be text such as `"TBD"`.
- `dates` groups equal rows (`type`, `date` and `description` all equal) across modules, numbered `D1`, `D2`… by first appearance in module order, then row order. Repeats inside one module pair by occurrence: first copies group together, then second copies.

### `PUT /courses/:id/outline`

```json
{
  "version": "…", "today": "2026-12-13", "name": "CS 1",
  "modules": [
    { "id": "m1", "name": "Arrays", "concepts": [
      { "id": "c1", "name": "Sorting", "difficulty": 3 },
      { "key": "new-1", "name": "Searching", "difficulty": 2 }] },
    { "key": "new-2", "name": "Graphs", "concepts": [] }
  ],
  "dates": [
    { "id": "D1", "type": "final", "date": "2027-05-09", "description": "", "modules": ["m1", "new-2"] },
    { "key": "new-3", "type": "quiz", "date": null, "description": "Quiz 1", "modules": ["m1"] }
  ],
  "removedConcepts": [{ "id": "c2", "finished": false }],
  "removedDates": []
}
```

Every module, topic and date has either a stored `id` or a new `key`, never both. `dates[].modules` holds module `id`s or `key`s. A removed module needs no list of its own: its topics are in `removedConcepts`.

`200`: `{ "course": <course above>, "plan": "updated" | "unchanged" | "needs_setup", "warnings": <as GET /schedule/warnings> }`

| Status | When | `error` |
|---|---|---|
| 400 | Malformed body, or a rule below is broken | Says which rule |
| 404 | No such course | `Course not found.` |
| 409 | `version` is out of date | `This course was changed somewhere else. Load the latest version and make your changes again.` |
| 409 | A topic sent as `finished: false` is now finished | `"Sorting" was finished after you opened this page. Load the latest version and make your changes again.` |
| 413 | Body over 1 MB | `This course is too big to save.` |

Rules (400): course, module and topic names aren't blank; difficulty is an integer 1–5; `type` and `description` are text or null; IDs are known and used once; keys are used once; each date lists at least one module, all present in `modules` and without repeats; `date` is null, a real date, or, for a stored `D…`, its stored text unchanged; every stored topic is in `modules` or `removedConcepts`, not both; every stored date is in `dates` or `removedDates`, not both.

Fixed messages: `Every course, module and topic needs a name.` · `Every date needs at least one module.` · `"2026-02-30" isn't a real date.` · a topic neither kept nor listed: `"Heaps" is missing from this save. Nothing was changed.`

`PATCH /upload/confirm/:courseId` is removed.

---

## Files

| File | Owner | Responsibility |
|---|---|---|
| Create `backend/src/services/outline.js` | A | Pure: version, grouping dates, checking a save, whether to replan |
| Create `backend/src/services/courseEditor.js` | A | Load a course for the editor; save and replan in one transaction |
| Modify `backend/src/db/courses.js` | A | `updateModules` can also set the course name |
| Modify `backend/src/routes/courses.js`, `routes/upload.js`, `index.js` | A | HTTP |
| Create `backend/src/__tests__/outline.test.js`, `courseEditor.test.js` | A | |
| Modify `backend/src/__tests__/courses.test.js`, `upload.test.js`, `db.test.js`, `startup.test.js` | A | |
| Create `frontend/src/lib/outline.js`, `outline.test.js` | B | Pure: the draft and every change to it |
| Modify `frontend/src/lib/dashboard.js`, `dashboard.test.js` | B | Progress by topic ID |
| Create `frontend/src/components/CourseEditor.jsx`, `CourseEditor.test.jsx` | B | Screen: draft state, saving, messages |
| Create `frontend/src/components/EditorDates.jsx`, `EditorModule.jsx`, `ConfirmPanel.jsx` | B | Dates list, one module card, in-page confirmation |
| Delete `frontend/src/components/ConceptReview.jsx` | B | Replaced |
| Modify `frontend/src/App.jsx`, `App.test.jsx`, `components/CoursesView.jsx`, `index.css`; create `components/CoursesView.test.jsx` | B | Opening the editor, unsaved-changes check, styles |

---

### Task 1 (A): Outline rules

**Files:** Create `backend/src/services/outline.js`, `backend/src/__tests__/outline.test.js`

**Interfaces — produces** (`course` is what `getCourse` returns):
- `outlineVersion(course) → string`: SHA-256 hex of the name, and for each module in order its ID, name, topics (`id`, `name`, `difficulty`) and date rows (`type`, `date`, `description`) in stored order.
- `groupDates(course) → [{ id, type, date, description, modules }]`
- `checkOutline(course, finishedIds: Set, body) → { name, modules }`. Throws `RequestError`. `modules` is ready for `updateModules`: new items without `id`, and each module's `assessmentDates` filled from `dates` in their given order. Names are trimmed. It checks neither `version` nor `today`.
- `needsReplan(before, after) → boolean`: true unless every module has the same ID and position, the same topic IDs in the same order with the same difficulty, and the same real dates (sorted).

- [ ] **Step 1: Write failing tests.** Build courses as plain objects. Cover:

```js
test('version changes with a name, difficulty, order, module id or date, and is stable otherwise')
test('groups a final shared by two modules into D1 with both ids')
test('pairs repeats by occurrence', () => {
  // m1 has two identical undated quizzes, m2 has one
  expect(groupDates(course).map((d) => d.modules)).toEqual([['m1', 'm2'], ['m1']]);
});
test('copies one changed date to every module it names')
test('dropping a module from a kept date needs no removedDates entry')
test('a date split off with a key leaves D1 on the other modules')
test('keeps "TBD" on a stored date, refuses it on a new one')
test('keeps a null type and the type "lab report"')
test('needsReplan: moving the last topic of m1 to the start of m2 is true')
test('needsReplan: renames and "TBD" to null are false; difficulty, order and a real date are true')
```

`it.each` refusals, each also asserting the message where the contract fixes one: `modules: []` with nothing listed; a topic without its ID; unknown topic, module and date IDs; a repeated topic ID, module ID and key; both `id` and `key`; neither; blank course, module and topic names; difficulty 0, 6, 2.5 and `"3"`; numeric `type`; date with `modules: []`, an unknown module and a repeated module; `2026-02-30`; a stored date not listed; a topic or date both kept and removed; missing `modules`, `dates`, `removedConcepts` or `removedDates`. Separately: `finished: false` for a finished topic throws status 409 naming it, and `modules: []` with every topic and date listed is accepted.

- [ ] **Step 2:** `cd backend && npx jest outline` — fails, module not found.
- [ ] **Step 3: Implement.** Use `isValidDate` from `lib/dates.js` and `RequestError` from `lib/errors.js`. One small function per rule.
- [ ] **Step 4:** Run again — passes.
- [ ] **Step 5:** Commit `feat(backend): check a course outline before saving it`.

### Task 2 (A): Load and save

**Files:** Create `backend/src/services/courseEditor.js`, `backend/src/__tests__/courseEditor.test.js`. Modify `backend/src/db/courses.js:59-69`, `backend/src/__tests__/db.test.js`.

**Interfaces**
- Consumes: Task 1; `rebuildIfPossible`, `getWarnings` (`services/planner.js`); `getFinished` (`db/plan.js`); `transaction` (`db/index.js`).
- Produces: `updateModules(id, modules, { confirmedAt, name } = {})`, where an omitted `name` is left alone. `describeCourse(course) → ` the contract's course. `saveOutline(courseId, body, today) → { course, plan, warnings }`.

`saveOutline` runs in one `transaction`: read the course (`RequestError('Course not found.', 404)`), compare `version` (409), `checkOutline`, `updateModules` with `confirmedAt` set only if it wasn't, then replan. First save: always try to rebuild. Later saves: rebuild only if `needsReplan`. `plan` is `updated` or, when `rebuildIfPossible` returns false, `needs_setup`; otherwise `unchanged`.

- [ ] **Step 1: Write failing tests** with `useTempData()` and a real database:

```js
test('renaming, moving and changing difficulty keep finished work')       // getFinished() before equals after, by conceptId
test('a refused save changes nothing')                                    // unlisted topic: getCourse, getPlan, getFinished all unchanged
test('a topic finished after the editor opened is refused with 409')
test('an old version is refused with 409 and the newer topic stays')
test('finishing a topic does not change the version')
test('removing a listed finished topic deletes only its progress')
test('changing an exam date rebuilds the plan')                           // plan === 'updated', new order in getPlan()
test('a new topic gets a day')                                            // its id is in getPlan()
test('a new module under the final is planned before it or reported')     // final covers it: every planned date < final, or warnings name the final
test('moving a topic across a module boundary rebuilds the plan')
test('a rename returns unchanged and leaves the plan alone')
test('the first save sets confirmedAt and plans the course; a later one keeps confirmedAt')
test('without study days the edit is saved and plan is needs_setup')
test('if the rebuild fails unexpectedly the edit is not saved')           // getCourse unchanged afterwards
test('two identical undated rows in one module both survive a save')
test('saving a deleted course is 404 and creates nothing')
```

In `db.test.js`: `updateModules` with `name` renames the course; without it the name stays.

- [ ] **Step 2:** `npx jest courseEditor db` — fails.
- [ ] **Step 3: Implement.** For the rebuild-failure test, `jest.mock('../services/scheduler')` wrapping the real module and make `buildPlan` throw a plain `Error` once.
- [ ] **Step 4:** Run again — passes.
- [ ] **Step 5:** Commit `feat(backend): save a course outline and replan together`.

### Task 3 (A): Routes

**Files:** Modify `backend/src/routes/courses.js`, `routes/upload.js`, `index.js`, and `__tests__/courses.test.js`, `upload.test.js`, `startup.test.js`.

**Interfaces — consumes:** `describeCourse`, `saveOutline`. **Produces:** the contract.

- `index.js`: mount `/courses` before the app-wide `express.json()`, as `/data` is (line 24). The other `/courses` routes read no body.
- `routes/courses.js`: `PUT /:id/outline` with its own `express.json({ limit: '1mb' })`; `GET /:id` returns `describeCourse`. A router error handler, like the one in `routes/data.js:74-80`, turns an oversized body into 413 and other unreadable bodies into 400 `Could not read this request.`
- `upload.js`: `POST /` and `POST /supplement` respond with `describeCourse(course)` plus `flaggedModules`. Delete the confirm route and the helpers only it used (`hasName`, `nameProblem`).

- [ ] **Step 1: Write failing tests.** `courses.test.js`: GET has `courseId`, `version`, `dates`, `finishedIds`; a saved outline round-trips through GET; 400 for an unsafe ID, a bad `today` and malformed JSON; 404; 409; an unexpected failure is a 500 hiding the cause. `upload.test.js`: upload and supplement return `version` and `dates`; a save using the version returned by supplement succeeds; `PATCH /upload/confirm/x` is 404. Remove the old confirm tests; each data-loss case they covered must exist in Task 1 or 2. `startup.test.js`, through the real server: an outline over 100 KB is accepted, one over 1 MB is 413 with a JSON `error`, and a preflight for `PUT /courses/x/outline` from `http://evil.example` isn't allowed that origin.
- [ ] **Step 2:** `npx jest courses upload startup` — fails. Implement. `npm test` — all pass.
- [ ] **Step 3:** Commit `feat(backend): add the outline route and remove the confirm route`.

---

### Task 4 (B): The draft

**Files:** Create `frontend/src/lib/outline.js`, `outline.test.js`. Modify `frontend/src/lib/dashboard.js:65-80`, `dashboard.test.js`.

**Interfaces — produces.** All functions are pure and return a new draft.

```
draft   = { name, modules, dates, nextKey }
module  = { key, id?, name, removed, concepts: [{ key, id?, name, difficulty, finished, removed }] }
date    = { key, id?, type, date, description, modules: [moduleKey], removed }
```
`key` is the stored `id`, or `new-1`, `new-2`… from `nextKey`. Array order is display order.

- `toDraft(course)`
- `renameCourse(draft, name)` · `addModule(draft, name)` · `updateModule(draft, key, changes)` · `shiftModule(draft, key, -1 | 1)`
- `addConcept(draft, moduleKey, name)` (difficulty 3) · `updateConcept(draft, key, changes)` · `shiftConcept(draft, key, -1 | 1)` · `moveConcept(draft, key, moduleKey)` (to the end)
- `addDate(draft)` (type `exam`, `date` null, `description` `''`, no modules) · `updateDate(draft, key, changes)` · `setDateFor(draft, key, date, moduleKeys)`
- Removing and undoing are `updateModule/updateConcept/updateDate(draft, key, { removed: true | false })`. A new item that is removed is left out of the request.
- `coveredModules(draft, date) → [moduleKey]`: its modules that aren't removed. `date.modules` keeps removed ones so Undo restores them.
- `needsModuleChoice(draft, date) → boolean`: no real date yet and more than one covered module.
- `hasUpcomingDate(draft, moduleKey, today) → boolean`: a kept, real date after `today`.
- `problems(draft) → string[]`: the contract's name message, and for each kept date with no covered module `Choose a module for "Quiz 2", or remove it.` (description, else type, else `this date`).
- `removals(draft) → { finished: [name], unfinishedCount, dates: [label] }`, including topics in removed modules.
- `toRequest(draft, version, today) → ` the `PUT` body. `isDirty(draft, course) → boolean`, comparing requests.

Rules from the spec: `addModule` joins every kept date that covers all kept modules (none if there are no modules yet). `setDateFor` with all covered modules updates the date; with some, it adds a new date (same type and description) for those and leaves the rest on the original.

- [ ] **Step 1: Write failing tests** using the contract's example course: an untouched draft isn't dirty and its request lists nothing removed; each function above; a new module joins the final that covers both modules but not a quiz that covers one; removing the only module of a date gives a problem, Undo clears it; a removed module lists its topics with the right `finished`; a topic moved out of a module before removing it is kept; dating one of three undated quizzes sends a `key` date and keeps `D1` on two modules; "TBD" goes back unchanged, and `type: null` and `"lab report"` too; `hasUpcomingDate` is false for no date, "TBD", `2026-02-30`, a past date and today; blank names give the fixed message. `dashboard.test.js`: two finished topics with the same name and different IDs count as two; the existing duplicate test uses the same `id` twice and still counts one.
- [ ] **Step 2:** `cd frontend && npx vitest run src/lib` — fails. Implement, using `isRealDate` from `lib/dashboard.js`; `perCourseProgress` counts `t.id`. Run again — passes.
- [ ] **Step 3:** Commit `feat(frontend): model course edits and count progress by topic`.

### Task 5 (B): The editor screen

**Files:** Create `CourseEditor.jsx`, `EditorDates.jsx`, `EditorModule.jsx`, `ConfirmPanel.jsx`, `CourseEditor.test.jsx` in `frontend/src/components/`. Modify `index.css`.

**Interfaces**
- Consumes: Task 4, the contract, `PlanWarning`, `sendJSON`, `requestJSON`, `localToday`.
- Produces: `<CourseEditor course onSaved onClose onDirtyChange onSetup />`. `onSaved(course, { firstReview })` runs after each successful save; `firstReview` is true when the opened course had no `confirmedAt`. `onClose()` is Cancel. `onDirtyChange(boolean)`.
- `<ConfirmPanel title confirmLabel cancelLabel danger onConfirm onCancel>{children}</ConfirmPanel>`: focuses its heading when shown, like `DeleteDataPanel`.

Layout follows the spec's editor sketch without "Add files" and the file line. Copy:
- Buttons: `Save and update plan` (first review: `Save and continue`), `Cancel`, `+ Add a topic`, `+ Add a module`, `+ Add a date`, `Undo`.
- Date notes: `No date yet. The syllabus says "TBD".` (stored text that isn't a real date) · `This date has passed. Is the year right?`
- Module notes: `No topics yet. Type them in.` · `No upcoming date covers this module, so its topics are planned last.`
- Removal panel: title `Save these changes?`; finished topics named with `This can't be undone.`; dates named; buttons `Go back` and `Delete them and save`. It appears when a finished topic or a date is removed. Unfinished topics need no second step.
- After a later save: `Saved. Your plan was updated.` / `Saved.` / `Saved. Finish setup to plan this course.` with a `Finish setup` button. `PlanWarning` shows the returned warnings.
- 409: the server's message and a `Load the latest version` button, which replaces the draft from `GET /courses/:id`.

The type list is quiz, exam, midterm, final and assignment, plus the current value if it is another. Every input has an accessible name that includes its item, such as `Difficulty of Sorting`. While saving, all controls are disabled.

- [ ] **Step 1: Write failing tests** with a stubbed `fetch`: changing the final's date once sends one date naming both modules; difficulty, rename, move and reorder reach the request; `✓` shows for finished topics; removing a finished topic asks first, `Go back` sends nothing, confirming sends `finished: true`; an unfinished one sends at once; Undo restores; dating a shared undated quiz asks which modules it covers; Save is disabled with the message while a date has no module; a blank name blocks Save; double-clicking Save sends one request; a failed request shows the error and keeps the edits; 409 shows the button, which loads the new version; each of the three `plan` results shows its text; `onDirtyChange` goes true on an edit and false after a save; a first review calls `onSaved` with `firstReview: true`.
- [ ] **Step 2:** `npx vitest run CourseEditor` — fails. Implement. Run again — passes.
- [ ] **Step 3:** Commit `feat(frontend): add the course editor`.

### Task 6 (B): Opening and leaving the editor

**Files:** Modify `frontend/src/App.jsx`, `App.test.jsx`, `components/CoursesView.jsx`, `index.css`. Create `components/CoursesView.test.jsx`. Delete `components/ConceptReview.jsx`.

**Interfaces**
- Consumes: `CourseEditor`, `ConfirmPanel`.
- Produces: `<CoursesView onAddCourse onChanged onEdit />`, with `onEdit(courseId) → Promise` rejecting if the course can't be loaded; the card then shows the error where delete errors appear.

- `VIEWS.REVIEW` shows `CourseEditor` with `courseData`. Upload and supplement lead to it as today.
- A card shows `Edit`, or `Finish review` and `Not reviewed yet` when `confirmedAt` is missing. Both load `GET /courses/:id` into `courseData` and open the editor, so the setup chat after a first review gets `courseId`.
- After a first review: store the returned course, then open the setup chat. After a later save: stay in the editor.
- After every save, increase `dataVersion` so the sidebar reloads names.
- Leaving an editor opened for a later edit clears `courseData`, so "Revisit setup" isn't tied to that course.
- Every user-started view change goes through one function, `leave(action)`: sidebar links, Add course, setup, the provider banner's button, and the editor's own Cancel. With unsaved changes it shows `ConfirmPanel` in the main area (`You have unsaved changes.`, `Keep editing`, `Discard changes`) and keeps the editor mounted. A `beforeunload` listener exists only while there are unsaved changes.

- [ ] **Step 1: Write failing tests.** `App.test.jsx`: with an edit made, the sidebar, Add course, setup and Cancel each show the panel; Keep editing keeps the typed text; Discard goes to the chosen screen; without edits there is no panel; `beforeunload` is prevented only while dirty; a first review opens the chat with that course's ID in the request; leaving a later edit and choosing Revisit setup sends `course: null`; the upload → supplement → editor path works. `CoursesView.test.jsx`: both button labels; a 404 from `onEdit` shows `Course not found.`
- [ ] **Step 2:** `npx vitest run App CoursesView` — fails. Implement. `npm test && npm run build` — passes.
- [ ] **Step 3:** Commit `feat(frontend): edit a course after setup`.

---

### Task 7 (one builder, after Tasks 3 and 6): Docs and checks in the real app

**Files:** Modify `README.md`, `brd.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/FRONTEND.md`, `docs/DECISIONS.md`, `docs/ERRORS.md`.

- [ ] Docs. API: the contract, the changed responses, and the removed route. DATABASE: saving by ID, with the new refusals, and dates grouped only for the editor. FRONTEND: component map, view flow, `lib/outline.js`. DECISIONS: whole-outline saves and version checks. ERRORS: the 409 and 413 messages. README and `brd.md`: editing after setup, difficulty included.
- [ ] Run `npm test` in `backend` and in `frontend`, then `npm run build`.
- [ ] Browser, both dev servers with a throwaway `DATA_DIR`. Create courses by importing a hand-made export file, so no AI is needed; include `preferences`, and leave `confirmedAt` out of one course. After its review the setup chat opens and reports that no provider is set, which is expected. Check: fix an exam date and see the plan move; add a module and see it join the final; remove a finished topic; edit in two tabs and get the 409; finish a review; finish a topic in one tab while removing it in another; leave with unsaved changes; use the keyboard only; narrow the window to 380 px.
- [ ] Docker, project `studyos-phase4-test`, with other host ports if 3000 or 3001 is in use: build, edit a course, restart, confirm it kept. Remove only that project and its volume.
- [ ] Commit `docs: explain editing a course`.
- [ ] Report what was checked, with any failure. An independent review follows.

## Not in this PR

Moving the old JSON import after all migrations, the files table and export field, upload size limits, file name decoding, the preview route and everything about images. They belong to PRs 2 and 3.
