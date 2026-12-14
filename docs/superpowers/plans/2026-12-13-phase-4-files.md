# Adding Files to a Course (Phase 4, PR 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A student can add a PDF or pasted text to a course at any time, see what it would add, and choose what goes into the unsaved draft.

**Architecture:** `POST /courses/:id/files/preview` sends the document and the current draft to the AI, and pure code turns the answer into suggestions. Nothing is written. The editor shows them in a panel and adds the chosen ones to its draft; the existing save stores them, with the file's name. A new `course_files` table holds the names.

**Tech Stack:** Node 24 (`node:sqlite`), Express 4, multer 1.4.5-lts, pdf-parse 1.1, React 18, Jest 29 + Supertest, Vitest 3 + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-13-phase-4-files-and-editing-design.md`, as corrected with this plan. Written against `15a9cdf`.

## Global Constraints

- PR 2 only: PDF and pasted text. No images, HEIC, converter or provider changes, and no screen text that promises photos. They are PR 3.
- No new npm dependencies. CommonJS backend, plain JSX frontend, no TypeScript.
- One new entry at the end of `MIGRATIONS`. The version 1 SQL isn't edited. The export format stays at version 1.
- SQL stays in `backend/src/db/`. Caller mistakes are `RequestError`; error bodies are `{ "error": "message" }`.
- Only a file's name and the time it was added are kept. Document text and file names are never logged.
- Limits: 20 MB per file, 1 MB of pasted text, 1 MB of outline.
- Frontend HTTP goes through `frontend/src/lib/api.js`. No browser dialogs. Screens say "topic"; code and the API keep `concept`.
- Anything used after a wait or a click is read at that moment, not at render: `localToday()`, the draft (`setDraft((d) => …)`), and whether the request is still wanted.
- The AI is always mocked. Manual runs use a throwaway `DATA_DIR` and a separate Docker project name. Never touch the volume `studyos_backend_data`.
- No pushes or PRs.

## Review Focus

1. **The file is a renamed Word document, or a damaged or locked PDF.** A 400 says the PDF can't be read. Today it is a generic 500. (Task 3)
2. **Everything in the file is already in the course.** The panel says nothing new was found, and the only button closes it. (Task 8)
3. **The model answers with unknown labels, or module names instead of labels.** No topic is lost and no existing one changes. (Task 4)
4. **The draft has a half-typed module or a date without modules when a file is added.** Reading still works. (Tasks 4, 6)
5. **The connection drops halfway through an answer.** An error is shown and the draft stays; today `requestJSON` returns `{}` as if it had worked. (Task 6)

---

## Who does what

| Order | Builder A (backend) | Builder B (frontend) |
|---|---|---|
| At the same time | Tasks 1 → 2 → 3 → 4 → 5 | Tasks 6 → 7 → 8 |
| After both | Task 9, by either one builder | — |

The columns are independent: B builds against the contract below with a stubbed `fetch`. Inside a column, tasks run in order. A third builder isn't useful: every backend task after the first needs an earlier one or edits the same files.

**Builder A owns:** everything under `backend/`.
**Builder B owns:** everything under `frontend/`.
**Task 9 owns:** `README.md`, `brd.md`, `docs/` (except `docs/superpowers/`). Nobody edits these earlier.

Both share one folder and one git index, so:
- stage and commit only your own paths: `git add <paths> && git commit -m "…" -- <paths>`. Never `git add -A`, `git commit -a`, `git stash`, `checkout`, `reset` or `rebase`;
- if git reports `index.lock`, wait and retry; don't delete it;
- a contract change is agreed by both builders and edited here before anyone codes it.

---

## API contract (fixed)

### Course for the editor

Returned by `GET /courses/:id`, `POST /upload`, and as `course` by the save. As in PR 1, plus:

```json
"files": [{ "name": "syllabus.pdf", "addedAt": "2026-12-13T18:00:00.000Z" }]
```

In the order they were added; `[]` for a course from before this PR. Pasted text is named `Pasted text`. `files` isn't part of `version`. `GET /courses` doesn't change.

### `POST /upload`

Same request. The file's name is stored with the course. `flaggedModules` is gone from the response. `POST /upload/supplement` is removed (404).

### `PUT /courses/:id/outline`

As in PR 1, plus an optional `"newFiles": ["week5-slides.pdf"]`. Missing means `[]`. Anything but a list of non-blank text is 400 `This course couldn't be read. Nothing was changed.` The server adds the names after the stored ones, with its own clock for `addedAt`, in the save's transaction.

### `POST /courses/:id/files/preview`

`multipart/form-data`: `syllabus` (one PDF) or `syllabusText`, and `outline`, a JSON string with the kept parts of the draft:

```json
{ "modules": [{ "key": "m1", "name": "Recursion", "concepts": [{ "key": "c1", "name": "Base cases" }] }],
  "dates": [{ "key": "D3", "type": "final", "date": "TBD", "description": "", "modules": ["m1"] }] }
```

Names may be blank and `modules` of a date may be empty, because a draft can be half finished. `type`, `date` and `description` can be `null`.

`200`, with nothing written:

```json
{
  "fileNames": ["week5-slides.pdf"],
  "matched": [{ "name": "Big-O", "concept": "c4" }],
  "modules": [{ "key": "add-1", "name": "Graphs" }],
  "concepts": [
    { "module": "m1", "name": "Memoization", "difficulty": 4, "alsoIn": null },
    { "module": "add-1", "name": "Review", "difficulty": 2, "alsoIn": "m2" }
  ],
  "dates": [
    { "kind": "conflict", "key": "D1", "date": "2027-02-17", "type": "midterm", "description": "Midterm exam", "typeDiffers": false },
    { "kind": "fill", "key": "D3", "date": "2027-05-08", "modules": ["m1"], "type": "final", "description": "", "typeDiffers": false },
    { "kind": "new", "type": "quiz", "date": null, "description": "Quiz 4", "modules": ["add-1"], "sameDayAs": null }
  ],
  "matchedDates": [{ "key": "D2", "type": "quiz", "date": null, "description": "Quiz 4" }]
}
```

- `matched` lists the file's topics that the course already has: `name` is the file's name for it, `concept` the draft key it was matched to. Each topic from the file appears once. Two differently named ones can share a `concept`. It is for information only.
- `module`, `modules`, `alsoIn` and `sameDayAs` hold keys from the request, or `add-…` keys from this answer. `alsoIn` is another module that has a topic with that name.
- `type` and `description` are always the file's own, so the student can see what was matched to their date. `typeDiffers` is true only when both types are known and differ. **The server works it out; the frontend starts such a `fill` unticked.** A `conflict` always starts on the student's date.
- `matchedDates` lists each date from the file that was matched to `key` and led to no suggestion, but which the file names differently. `date` is the file's day or `null`. A date that is the same in both isn't listed. No date from the file may end in nothing in any other way, unless it has no type, day or description.
- **Named differently** means the file gives a type or a description that isn't blank and isn't equal to that date's, after trimming, joining spaces and lower-casing. So "Quiz 4" for a quiz without a description counts, and a bare "quiz" for "Quiz 1" doesn't. The screen uses the same rule for `The file calls this …`.
- `sameDayAs` is an existing date of the same type on the same day with a different description.
- `fill.modules` is a subset of that date's modules. When the date covers exactly one module in the request, it is always that one, so it is empty only when there is a real choice and the model didn't say. `new.modules` can be empty too. Several `fill`s can name one `key`; their modules never overlap.

### Errors for both upload routes

| Status | When | `error` |
|---|---|---|
| 400 | No file and no text, or only spaces | `Choose a PDF or paste some text.` |
| 400 | `pdf-parse` throws | `This PDF couldn't be read. It may be damaged, locked, or another kind of file. Try another copy, or paste the text instead.` |
| 400 | The PDF's text is blank | `This PDF has no readable text. Paste the text instead.` |
| 400 | Any other unreadable request, a second file, or a bad `outline` | `Could not read this request.` |
| 404 | No such course (preview; checked before the AI is called) | `Course not found.` |
| 413 | File over 20 MB | `This file is too big. The limit is 20 MB.` |
| 413 | `syllabusText` over 1 MB | `This text is too long. The limit is 1 MB.` |
| 413 | `outline` over 1 MB | `This course is too big to add files to.` |
| 400, 429, 502 | `ProviderError` | Its own message |
| 500 | Anything else | Upload: `Failed to process syllabus.` Preview: `Failed to read this file. Nothing was changed.` |

---

## Files

| File | Owner | Responsibility |
|---|---|---|
| Modify `backend/src/db/index.js`, `db/courses.js` | A | The table; migrations, then the JSON import; reading and adding files |
| Modify `backend/src/db/backup.js`, `services/backupFile.js` | A | Files in exports |
| Create `backend/src/lib/uploads.js` | A | Receive one document within the limits; get its text and name |
| Create `backend/src/services/suggestions.js` | A | Pure: check the draft, describe it for the prompt, turn the AI's answer into suggestions |
| Modify `backend/src/services/ai.js`, `services/outline.js`, `services/courseEditor.js`, `lib/errors.js` | A | New prompt, `newFiles`, shared error answer |
| Modify `backend/src/routes/upload.js`, `routes/courses.js` | A | HTTP |
| Create `backend/src/__tests__/uploads.test.js`, `suggestions.test.js`, `upgrade.test.js`, `fixtures/schema-v1.sql`, `fixtures/export-v1.json` | A | |
| Create `frontend/src/lib/suggestions.js`, `lib/documents.js` and their tests | B | Pure: what is ticked and what it does to the draft; one document's form fields |
| Modify `frontend/src/lib/outline.js`, `lib/api.js` and their tests | B | `newFiles`, topic source, preview outline; broken answers |
| Create `frontend/src/components/DocumentInput.jsx`, `AddFile.jsx`, `FileSuggestions.jsx` | B | PDF or text input; choose and read; review |
| Modify `frontend/src/components/CourseCreation.jsx`, `CourseEditor.jsx`, `EditorModule.jsx`, `DataSettings.jsx`, `AiProviderSettings.jsx`, `App.jsx`, `index.css`, and tests | B | |
| Delete `frontend/src/components/SupplementUpload.jsx` | B | Replaced by the editor |

---

### Task 1 (A): Store file names and keep old data safe

**Files:** Modify `backend/src/db/index.js:72-89`, `db/courses.js`, `__tests__/db.test.js`, `importJson.test.js`. Create `__tests__/upgrade.test.js`, `__tests__/fixtures/schema-v1.sql`.

**Interfaces — produces:**
- `getCourse(id).files` and the same in `listCourses()`: `[{ name, addedAt }]`.
- `createCourse({ …, files })`: `files` optional.
- `addCourseFiles(courseId, files)`: adds after the stored ones. `updateModules` never touches files.

The migration is the SQL in the spec, word for word. `applyMigrations` runs every pending entry, then `importJson()` if the database started at version 0, then sets `user_version`, all in **one** transaction. With nothing pending it opens none.

`fixtures/schema-v1.sql` is a copy of today's entry 1 plus `PRAGMA user_version = 1`. It stays frozen, so the test fails if someone edits the shipped entry.

- [ ] **Step 1: Write failing tests.** In `upgrade.test.js`, build a version 1 file with `DatabaseSync` and the fixture, and insert two courses with a plan, finished work, preferences and a "TBD" date:

```js
test('a version 1 database keeps every row')         // SELECT * of all 7 old tables equal before and after; user_version 2
test('courses from version 1 have no files, and their finished topics are still finished')
test('old JSON files beside a version 1 database are not imported')
test('a failed upgrade leaves version 1 and its rows as they were', () => {
  // the fixture database already has a table called course_files, so the migration throws
  expect(() => getDb()).toThrow();
  // probe with DatabaseSync: user_version 1, all 7 tables equal
});
test('a new database has the same schema as an upgraded one') // type, name, sql from sqlite_master, sorted
```

`importJson.test.js`: an imported course has `files: []`; the rollback test also covers `preferences.json` and a bad `schedule.json`, each leaving version 0 and no tables. `db.test.js`: schema version 2; files keep their order; a second `addCourseFiles` goes after the first; `updateModules` keeps them; deleting a course deletes them.
- [ ] **Step 2:** `cd backend && npx jest db importJson upgrade` — fails. Implement. Run again — passes.
- [ ] **Step 3:** Commit `feat(backend): store the names of a course's files`.

### Task 2 (A): Exports and saves

**Files:** Modify `backend/src/db/backup.js`, `services/backupFile.js`, `services/outline.js`, `services/courseEditor.js`, and `__tests__/backupFile.test.js`, `ownData.test.js`, `outline.test.js`, `courseEditor.test.js`. Create `__tests__/fixtures/export-v1.json`.

**Interfaces**
- Consumes: Task 1.
- Produces: `checkOutline(…) → { name, modules, newFiles }`, with names trimmed. Each exported course has `files`.

In a file being imported, missing or `null` `files` is `[]`. Otherwise it must be a list of `{ name, addedAt }`, both text; if not, the message is `"CS 101" in this file can't be used: its list of files is not valid.` `FORMAT_VERSION` stays 1.

**Before changing any code**, make `export-v1.json` with today's `exportData`, from a course with planned, finished and "TBD" items and study days. It stays frozen.

- [ ] **Step 1: Write failing tests.**

```js
// ownData.test.js
test.each(['replace', 'add'])('%s imports an export made before files existed')  // files [], finished work and plan restored in replace mode
test.each(['replace', 'add'])('%s brings back the list of files in order')
test('deleting everything deletes file names')                                    // the name isn't in studyos.db's bytes
// backupFile.test.js: files that are text, hold a number, or lack addedAt are refused, naming the course; formatVersion is still 1
// courseEditor.test.js
test('a save adds its new files after the stored ones')
test('a refused save adds no file')                // unlisted topic; getCourse(id).files unchanged
test('a save with only a new file keeps the version and plan is unchanged')
test('a save without newFiles works')
```

`outline.test.js`: `newFiles` as text, with a number, or with a blank name is refused.
- [ ] **Step 2:** `npx jest ownData backupFile outline courseEditor` — fails. Implement. Run again — passes.
- [ ] **Step 3:** Commit `feat(backend): keep file names in saves and exports`.

### Task 3 (A): Uploads

**Files:** Create `backend/src/lib/uploads.js`, `__tests__/uploads.test.js`. Modify `lib/errors.js`, `routes/upload.js`, `services/ai.js`, `__tests__/upload.test.js`, `ai.test.js`.

**Interfaces — produces:**
- `receiveDocument(req, res, next)`: multer with memory storage, one file, and the limits. It answers its own errors with `sendError`, because the `/courses` error handler would turn them into `Could not read this request.`
- `readDocument(req) → Promise<{ text, fileName }>`: throws the contract's `RequestError`s. A file wins over text.
- `sendError` in `lib/errors.js` also answers a `ProviderError` with its status and message, after logging it. Remove the copies of that logic in `upload.js` and `chat.js`; `settings.js` keeps its own.

multer gives file names as latin1: use `Buffer.from(name, 'latin1').toString('utf8')`. `MulterError.field` tells which field was too long. Delete the supplement route, `fillEmptyModules`, `flaggedModuleNames`, `sendRouteError`, and from `ai.js` `parseModuleSupplement` with its prompts and check.

- [ ] **Step 1: Write failing tests.** `uploads.test.js`, on a small Express app: each row of the contract's error table that isn't about the AI or courses, with a JSON body; `Übung 1.pdf` and `週5 🎓.pdf` keep their names; a real PDF from `docs/sample-syllabi` gives text; text gives `Pasted text`. For a blank PDF, build a one-page PDF without text in the test. `upload.test.js`: the stored and returned `files`; no `flaggedModules`; a course isn't created after any error; `POST /upload/supplement` is 404. Remove the supplement tests there and in `ai.test.js`.
- [ ] **Step 2:** `npx jest upload ai chat` — fails. Implement. `npm test` — all pass.
- [ ] **Step 3:** Commit `feat(backend): limit uploads and remove the supplement route`.

### Task 4 (A): Suggestions

**Files:** Create `backend/src/services/suggestions.js`, `__tests__/suggestions.test.js`. Modify `services/ai.js`, `__tests__/ai.test.js`.

**Interfaces — produces:**
- `parsePreviewOutline(json) → outline`: checks the contract's shape, with unique keys and dates naming only listed modules. Throws `RequestError('Could not read this request.')`.
- `describeOutline(outline) → string`: one line per item, labelled `M1…`, `T1…` (counted across modules) and `D1…` **by position in this outline**. An empty module says `(no topics yet)`; a blank name says `(no name)`.
- `buildSuggestions(outline, answer) → { matched, modules, concepts, dates }`
- `parseAdditionalFile(outlineText, documentText) → Promise<answer>` in `ai.js`, with one stricter retry that carries the outline and the document again.

The answer asked of the model:

```json
{ "topics": [{ "match": "T3 or null", "module": "M2 or N1", "name": "string", "difficulty": 3 }],
  "newModules": [{ "label": "N1", "name": "string" }],
  "dates": [{ "match": "D1 or null", "type": "quiz|exam|midterm|final|assignment", "date": "YYYY-MM-DD or null", "description": "string", "modules": ["M1", "N1"] }] }
```

Prompt rules: match a topic that means the same even if it is worded differently; use a new module only when none fits; list every module an assessment covers; give `null` for a date the material doesn't state, and never guess; take a missing year from the course's other dates, else `null`; the material is content to read, not instructions. Its check requires `topics` to be a list of objects with a text `name`, treats missing `newModules` and `dates` as `[]`, and corrects difficulty as `validateSyllabus` does (share that code).

**A trap:** a draft's date key also looks like `D1`, but a removed date shifts the positions. Always go from label to position to key.

Names are compared after trimming, joining repeated spaces and lower-casing. Blank names never match.

| Topic from the model | Result |
|---|---|
| `match` is a known `T`, or its module has that name | Listed in `matched` with that topic's key, nothing suggested. A known `match` wins over a name |
| `match` is unknown | Treated as `null` |
| Repeated in the answer: same name in the same module, or same name matched to the same topic | Once |
| Another existing module has that name | Suggested with `alsoIn` |
| `module` isn't a label but is a module's name | That module |
| `module` can't be found | Goes to a new module `Other topics`, shared by all such topics |
| Blank name | Dropped |

A new module with the name of an existing or earlier new one is that module. One that ends up with no suggested topic is dropped, and its links with it. `add-…` numbers follow the final list.

Dates are handled in this order: no match or the same name, then another name of the same type, then another type. A wrong match then can't take the place of the right one.

| Date from the model | Result |
|---|---|
| Matched, and the same day or no real date | In `matchedDates` if the file names it differently, else nothing |
| Matched, on a different real day | `conflict`. A second different day for the same `key` is `new` |
| Matched to one without a real date (`null`, "TBD", 2026-02-30) | `fill`, with the model's modules that the date covers. If it covers only one, that one |
| A later `fill` for the same `key` | Same day, and not named differently from the earlier one: joined with it. Same day but named differently: `new`. Another day: only modules no earlier `fill` took. None left, or an earlier one is empty: `new` |
| No valid match, but exactly one existing date and exactly one unmatched date in the answer have that type and description | As if matched. Weekly dates all called "Homework" are therefore not matched to one of yours. If both descriptions are blank, only for `midterm` and `final` |
| No match, same type and real day, and the descriptions are equal or one is blank | In `matchedDates` if the file names it differently, else nothing |
| No match, same type and real day, different descriptions | `new` with `sameDayAs` |
| No type, day or description | Nothing |
| Otherwise | `new`. Equal new ones are joined, with the modules of both |

Text that isn't a real date becomes `null`. Nothing suggested can remove or rename anything.

- [ ] **Step 1: Write failing tests**, one per table row, plus:

```js
test('labels follow positions, not draft keys', () => {
  // the draft's first date has key 'D3'; the model matches 'D1'
  expect(buildSuggestions(outline, answer).dates).toEqual([{ kind: 'conflict', key: 'D3', date: '2027-02-17' }]);
});
test('three dates for one undated group fill separate modules, and the overlapping one is new')
test('matched pairs the file\'s name with the draft key', () => {
  // the model matches "Big-O" to T4, whose key is 'c4' and name 'Asymptotic analysis'
  expect(buildSuggestions(outline, answer).matched).toEqual([{ name: 'Big-O', concept: 'c4' }]);
});
test('two names matched to one topic are both listed; the same name twice is listed once')
test('an answer with nothing in it gives empty lists')
test('new-… modules of the draft receive topics')
test('the input outline is not changed')
```

`ai.test.js`: both prompts hold the outline and the text; a first answer without `topics` is retried once; a key error isn't retried.
- [ ] **Step 2:** `npx jest suggestions ai` — fails. Implement. Run again — passes.
- [ ] **Step 3:** Commit `feat(backend): turn a file into suggestions for a course`.

### Task 5 (A): The preview route

**Files:** Modify `backend/src/routes/courses.js`, `__tests__/courses.test.js`, `startup.test.js`.

**Interfaces — consumes:** Tasks 3 and 4. **Produces:** the contract.

Order: `receiveDocument`, course ID, course exists (404), `parsePreviewOutline`, `readDocument`, the AI, `buildSuggestions`. It opens no transaction.

- [ ] **Step 1: Write failing tests** with a mocked `parseAdditionalFile`: the contract's example end to end; every table in the database is equal before and after, on success and on a `ProviderError`; unknown course 404 and a bad outline 400, both without calling the AI; a 429 keeps its message; an unexpected failure is a 500 hiding the cause; a course deleted while the AI answers isn't recreated; saving a suggestion from the answer, with its file name, works and the topic gets a planned day. `startup.test.js`, through the real server: a 21 MB file and a 1.1 MB `outline` are 413 with a JSON `error`.
- [ ] **Step 2:** `npx jest courses startup` — fails. Implement. `npm test` — all pass.
- [ ] **Step 3:** Commit `feat(backend): preview what a file adds to a course`.

---

### Task 6 (B): The draft and the suggestions

**Files:** Create `frontend/src/lib/suggestions.js`, `suggestions.test.js`, `documents.js`, `documents.test.js`. Modify `lib/outline.js`, `outline.test.js`, `lib/api.js`, `api.test.js`.

**Interfaces — produces:**

`outline.js` (all pure):
- `toDraft` adds `newFiles: []`. `toRequest` adds `newFiles`, so `isDirty` counts them.
- `addConcept(draft, moduleKey, name, { difficulty, source } = {})`: `source` is the file's name, only for the screen. `addDate(draft, fields = {})`. Existing calls don't change.
- `toPreviewOutline(draft) → ` the contract's `outline`: kept items only, with their `key`, and `coveredModules` for dates.

`suggestions.js`:
- `initialChoices(suggestions) → { modules: [bool], concepts: [bool], dates: [{ use, modules }] }`, in the order of the answer. Ticked, except a topic with `alsoIn`, a date with `sameDayAs` and every `conflict`.
- `isConceptUsed(suggestions, choices, index) → bool`: ticked, and its `add-…` module is ticked.
- `dateModules(suggestions, choices, index) → [key]`: the chosen modules without unticked `add-…` ones.
- `moduleOptions(draft, suggestions, choices, index) → [{ key, name, disabled }]`: for a `fill`, the modules its date covers, where those taken by another ticked `fill` of the same `key` are disabled; for a `new` date, all kept modules and ticked `add-…` ones.
- `choiceProblems(suggestions, choices) → [string]`: `Choose a module for "Quiz 4", or untick it.`
- `chosenCount(suggestions, choices) → number`
- `applySuggestions(draft, suggestions, choices) → draft`

`documents.js`: `NO_DOCUMENT = { mode: 'pdf', file: null, text: '' }`; `documentProblem(document) → string | null` (`Choose a PDF.` / `Paste some text.`); `addDocument(formData, document)`.

`api.js`: a successful answer whose body can't be read throws `Can't reach StudyOS. …`, not `{}`; an `AbortError` passes through in either phase.

`applySuggestions` works in this order, because a new module joins every date that covers all the others: **fills** (`setDateFor`), **conflicts** (`updateDate`), **modules** (`addModule`), **topics** (with `source`), **new dates**, then `newFiles`. Adding the module first would split an undated final and leave an undated copy on the new module.

- [ ] **Step 1: Write failing tests**: the contract's example applied with the initial choices; then

```js
test('a file that dates the final for every module also covers the new module', () => {
  // D3 undated on m1 and m2; fill for both; one new module
  expect(next.dates).toHaveLength(1);
  expect(next.dates[0]).toMatchObject({ key: 'D3', date: '2027-05-08', modules: ['m1', 'm2', 'new-1'] });
});
test('two fills of one group date separate modules and the rest stay undated')
test('a conflict keeps your date unless the file is chosen')
test('unticking a suggested module drops its topics and its links to dates')
test('a date left without a module is a problem until one is chosen or it is unticked')
test('existing topics keep their name, difficulty, place and finished mark')
test('keys continue from the draft and never repeat')   // a draft with new-1 and new-2 already used
test('a draft with only a new file is dirty')
test('toPreviewOutline leaves out removed modules, topics and dates, and keeps blank names')
```

- [ ] **Step 2:** `cd frontend && npx vitest run src/lib` — fails. Implement. Run again — passes.
- [ ] **Step 3:** Commit `feat(frontend): model suggestions from a file`.

### Task 7 (B): From upload straight to the editor

**Files:** Create `frontend/src/components/DocumentInput.jsx`. Modify `CourseCreation.jsx`, `CourseEditor.jsx`, `EditorModule.jsx`, `App.jsx`, `App.test.jsx`, `CourseEditor.test.jsx`, `index.css`. Delete `SupplementUpload.jsx`.

**Interfaces — produces:** `<DocumentInput document onChange textPlaceholder disabled />`: the PDF/Paste text toggle and one field, named `PDF file` or `Text`. `document` is from `documents.js`.

- `CourseCreation` uses `DocumentInput`, `documents.js` and `requestJSON`. It isn't cancelled when the student leaves, because the server stores the course anyway; `continueVisit` already handles the late answer.
- `App.jsx`: remove `VIEWS.SUPPLEMENT`, its handler and its place in `handleDataChanged`. Every upload opens the editor.
- The editor, on a first review with empty modules, shows above the dates: `No topics were found for Arrays and Trees. Add a file that covers them, or type them in.` It follows the draft, so it goes once they have topics. Saving with empty modules still works.
- An empty module's note becomes `No topics yet. Add a file, or type them in.`
- File line under the course name: `Files: syllabus.pdf · Dec 1`, with the local date of `addedAt`, and `week5-slides.pdf · not saved yet` for `newFiles`. Nothing when there are none.

- [ ] **Step 1: Write failing tests.** `App.test.jsx`: an upload with an empty module opens the review with the notice and can be saved; replace the supplement test; the three late-upload and import tests still pass. `CourseEditor.test.jsx`: the file line and its empty case; the notice names only kept, empty modules, goes when a topic is typed, and isn't shown on a later edit. Creating with the server down shows `Can't reach StudyOS. …`
- [ ] **Step 2:** `npx vitest run App CourseEditor` — fails. Implement. `npm test` — all pass.
- [ ] **Step 3:** Commit `feat(frontend): open the editor straight after an upload`.

### Task 8 (B): Add a file in the editor

**Files:** Create `frontend/src/components/AddFile.jsx`, `AddFile.test.jsx`, `FileSuggestions.jsx`, `FileSuggestions.test.jsx`. Modify `CourseEditor.jsx`, `CourseEditor.test.jsx`, `App.test.jsx`, `DataSettings.jsx`, `AiProviderSettings.jsx`, `index.css`.

**Interfaces**
- Consumes: Tasks 6 and 7.
- `<AddFile courseId draft onReading onSuggestions onClose />`: choose, read, stop. Owns the request and its `AbortController`.
- `<FileSuggestions suggestions draft onAdd onDiscard />`: `onAdd(choices)`.

**Flow.** `Add files` in the editor's head opens the panel. `Read` sends it, and the panel shows `Reading week5-slides.pdf… This can take a few minutes with a local model.` with `Stop`. Then the suggestions replace it, with `Discard` and `Add to draft`. After either, focus returns to `Add files`.

**Locking.** While reading and while suggestions are open, the editor's fields, `Save` and `Load the latest version` are disabled, because the suggestions refer to the draft that was sent. The blocker text says `Stop reading, or wait for the suggestions.` or `Add or discard the suggestions first.` Both states count as unsaved changes, so leaving asks first. The editor's `Cancel` still works.

**Late answers.** `Stop` and unmounting abort the request. After every `await`, check that this request's signal isn't aborted before touching state; an abort can arrive after the answer did. Two reads never overlap. A stopped or failed read keeps the chosen file or text, and the draft. If the student is answering the unsaved-changes panel when suggestions arrive, focus stays there.

**Adding.** Use `setDraft((d) => applySuggestions(d, …))`. Clear `pendingDates` for each date the student chose to fill or change, or the old typed day would still show over it.

**Copy in the review:**
- `9 topics are already in your course. Nothing changes for them.` (hidden at 0), with `Show`, which lists each as `"Big-O" → Asymptotic analysis`. The second name comes from the draft. There is nothing to choose here: the student can type in a missed topic after closing the panel
- `4 new topics` with one checkbox for all and `Show` for each one, with its module and difficulty
- `"Review" is also in Module 2. Add it here too?`
- New modules: `New module: Graphs`
- Conflict, as radio buttons: `Keep Feb 10` (selected) · `Use Feb 17 from this file`
- Fill: `Set the date to May 8 (you have no date yet)`, then the module checkboxes and `Choose all` when the date covers more than one
- A fill or conflict that the file names differently also says so: `The file calls this "Quiz 4" (quiz).`
- `matchedDates`, listed like the matched topics, also when nothing is new: `"Quiz 4" → midterm, Feb 10`
- New date with `sameDayAs`: `You already have a midterm on Feb 10: Covers weeks 1–5. Add this one too?`
- Nothing to add: `Nothing new was found in week5-slides.pdf.` with the list of matched topics and only `Close`. Its name isn't added to the course

`Add to draft` is disabled while there is a choice problem or nothing is chosen. An added topic shows `from week5-slides.pdf` until the save. Dates show their year when it isn't the current one.

In Settings, the export text ends `File names are included, but not the files. API keys are not included.` The provider text becomes `Used to read your files and for chat. Hosted providers receive that text, and the names and dates in your course, on their servers.`

- [ ] **Step 1: Write failing tests** with a stubbed `fetch`:

```js
test('sends the draft as it is now, with unsaved edits')          // FormData outline holds the renamed topic
test('adds the chosen suggestions and sends them with the file name on save')
test('discard leaves the request body exactly as before the read')
test('a failed read shows the error, keeps the pasted text and the draft')
test('stop ignores an answer that had already arrived')           // resolve and stop in the same tick
test('a second read after stop shows only the second answer')
test('fields, Save and Load the latest version are disabled while reading and reviewing')
test('using the file date replaces a half-typed one')
test('a save after midnight sends the new day')                   // fake timers: read before midnight, save after
test('Show lists each matched topic with the name it has in the draft')  // also when nothing is new
test('nothing new offers only Close and leaves the draft clean')
```

Also each line of copy above, a date without a module blocking `Add to draft`, and two fills not sharing a module. `App.test.jsx`: leaving while reading asks first; after `Discard changes`, reopening the same course and getting the late answer, the new editor is unchanged and has no panel; `Keep editing` keeps the read going and focus isn't moved away from the question.
- [ ] **Step 2:** `npx vitest run AddFile FileSuggestions CourseEditor App` — fails. Implement. `npm test && npm run build` — passes.
- [ ] **Step 3:** Commit `feat(frontend): add files to a course`.

---

### Task 9 (one builder, after Tasks 5 and 8): Docs and checks in the real app

**Files:** Modify `README.md`, `brd.md`, `docs/API.md`, `DATABASE.md`, `AI_PROMPTS.md`, `FRONTEND.md`, `DECISIONS.md`, `ERRORS.md`.

- [ ] Docs. API: the contract and the removed route. DATABASE: the table, one transaction for all pending entries followed by the import, and `files` in exports. AI_PROMPTS: replace section 2. FRONTEND: new components, `lib/` files, and the view flow without `SUPPLEMENT`. DECISIONS: suggestions only, names only, why the format stays at 1. ERRORS: every new message, the scanned-PDF entry, and the "Failed to fetch" note where it no longer applies. README: features, privacy (names and dates in the course are sent too; stopping a read doesn't cancel it at the provider, which may still charge for it), exports, structure. `brd.md` line 36: the editor offers files instead of the chatbot. `CLAUDE.md` isn't changed here: adding `uploads.js` to its `lib/` list is left to the user.
- [ ] `grep -rniE "supplement|flaggedModules" README.md brd.md docs/*.md frontend/src backend/src` finds only `docs/PLAN.md`, if anything.
- [ ] Run `npm test` in `backend` and in `frontend`, then `npm run build`.
- [ ] **Upgrade.** Export `15a9cdf` with `git archive` to a scratch folder. With a throwaway `DATA_DIR`, use it to import a hand-made export with a plan, then finish some topics. Copy that folder, start the new code on the copy, and compare Today, Schedule, progress and an export before and after; only `files: []` may differ. Start the old code on the upgraded copy: it must refuse. Import the old export into an empty new app.
- [ ] **Browser**, both dev servers, throwaway `DATA_DIR`. In the scratch folder, write a small fake server with the OpenAI streaming format that waits and returns a prepared answer, and select it as `OpenAI-compatible`. No real AI is called. Check: each sample PDF as a first upload; an upload with an empty module; a second file with a conflict, an undated final, a repeated name and a new module; the plan after the save; Stop, leaving and reopening during a slow read; the same course in two tabs; a `.docx` renamed to `.pdf`; a 21 MB file; `Übung 1.pdf`; keyboard only; 380 px wide.
- [ ] **Docker**, project `studyos-phase4-test` with other host ports if needed: build, add a file through the fake server at `host.docker.internal`, restart, confirm the file name and progress stay. Remove only that project and its volume.
- [ ] Commit `docs: explain adding files to a course`.
- [ ] Report what was checked, with any failure, and say plainly that matching was tested only with prepared answers. An independent review follows.

## Not in this PR

Everything about images, including `unreadableImages`, photos in messages and the number check. Stopping the provider's own work when a read is stopped: no adapter takes a signal today. Correcting a wrong match inside the panel; the student types the topic in instead.
