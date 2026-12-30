# API.md — StudyOS

Load this file when writing or consuming any backend route.

All routes are mounted at the root by `backend/src/index.js` — there is no
`/api` prefix. There is no authentication; every route is open (this is a
personal, local, single-user tool). All responses are JSON, except the calendar feed. All error
responses have the shape `{ "error": "message" }`.

Every request must be addressed to `localhost`, `127.0.0.1`, `[::1]` or a name in
`ALLOWED_HOSTS`, on any port. Any other `Host` header gets `403` and a message that
starts with `Open StudyOS at localhost or 127.0.0.1.`
(`backend/src/lib/localOnly.js`). This check runs before CORS, so a browser page on
another origin can't read the message.

Except for `GET` and `HEAD`, a request with an `Origin` header must come from StudyOS's own page: an address in
`FRONTEND_URL` (by default `http://localhost:5173` and `http://localhost:3000`), or
the host the request is sent to. Any other origin, including `null`, gets `403` and a
message that starts with `This request came from a page that is not part of StudyOS.`
before the body is read (`backend/src/lib/ownPagesOnly.js`). Requests without the
header, such as from `curl`, are accepted. CORS hides the answers to `GET` and `HEAD` from
other websites, and these requests only read. The one exception is `GET /cards/queue`, which
adds missing topic cards; repeating it changes nothing.

### Today's date

Routes whose result depends on the date accept `today`, the student's local date
as `YYYY-MM-DD`. The browser sends it (`frontend/src/lib/today.js`) so the plan
starts on the student's day even when the server runs in another timezone, as in
Docker. It goes in the JSON body for `POST`, `PUT` and `PATCH` and in the query string
for `GET` and `DELETE`.

- If `today` is missing, the server's local date is used.
- If it isn't a real calendar date (`2026-02-30`, `07/06/2026`), the route returns
  `400` with `today must be a real date written as YYYY-MM-DD.`

It is accepted by `POST /schedule/generate`, `PATCH /schedule/complete`, `PATCH /schedule/move`,
`GET /schedule/warnings`, `POST /chat`, `GET /courses`, `PUT /courses/:id/outline`,
`DELETE /courses/:id`, `POST /data/import`, `GET /cards/queue`, `POST /cards`,
`POST /cards/:id/review`, `POST /sessions`, `GET /todos`, `POST /todos`, `PUT /todos/:id`,
`PATCH /todos/:id` and `GET /insights`.

---

## Upload — `backend/src/routes/upload.js`

### `POST /upload`
Parse a syllabus and create a new course.

**Request:** `multipart/form-data`

| Field | Type | Required | Notes |
|---|---|---|---|
| `courseName` | string | No | Defaults to `"Untitled Course"` |
| `syllabus` | file (PDF) | One of `syllabus`, `images` or `syllabusText` | Up to 20 MB. The first of the three that is sent is used |
| `images` | 1 to 8 files (PNG, JPEG or WebP) | | Photos of one document, in order. Up to 12 MB together, and 20 MB each |
| `syllabusText` | string | | Pasted text, up to 1 MB |

**Response `200`:**
```json
{
  "courseId": "cs-101-abc123",
  "id": "cs-101-abc123",
  "name": "CS 101",
  "createdAt": "2026-07-02T18:00:00.000Z",
  "mode": null,
  "modules": [
    {
      "id": "6f0c…-uuid",
      "name": "Arrays",
      "concepts": [{ "id": "a41b…-uuid", "name": "Dynamic arrays", "difficulty": 2 }],
      "assessmentDates": [{ "type": "quiz", "date": "2026-07-10", "description": "" }]
    }
  ],
  "version": "9f2c…",
  "dates": [{ "id": "D1", "type": "quiz", "date": "2026-07-10", "description": "", "modules": ["6f0c…-uuid"] }],
  "finishedIds": [],
  "files": [{ "name": "syllabus.pdf", "addedAt": "2026-07-02T18:00:00.000Z" }],
  "fromImages": false,
  "unreadableImages": []
}
```
`fromImages` says that photos were read, and `unreadableImages` names those the model couldn't
read. Their names are left out of `files`.
`version`, `dates`, `finishedIds` and `files` are for the editor; see
[`GET /courses/:id`](#get-coursesid).
Every module and concept has a permanent `id`. A concept's `id` is also its task
`id` in the schedule.
A module can come back with no concepts; the editor points it out.

**Errors:** no course is created for any of these. `lib/uploads.js` answers the first two
kinds for both upload routes.
- `400`: there is no file, photo or text, the PDF can't be read or has no text, a photo isn't
  a PNG, JPEG or WebP image (the contents count, not the name), there are more than 8, or the
  request is unreadable (not `multipart/form-data`, or more than one PDF). Also when the model is
  known not to read images.
- `413`: the file is over 20 MB, the photos over 12 MB together, or the text over 1 MB.
- Provider errors use the statuses under [AI provider errors](#ai-provider-errors); `500` if
  saving the course fails.

---

## Chat — `backend/src/routes/chat.js`

### `POST /chat`
Single endpoint for both the one-time setup conversation and the ongoing
rescheduler, disambiguated by `mode`.

**Request body:**
```json
{
  "messages": [{ "role": "user", "content": "string" }],
  "course": { "id": "string", "name": "string" },
  "mode": "reschedule"
}
```
- `messages` — required, non-empty array. Each item needs `role` (`"user"`
  or `"model"`) and a string `content`. This is the full conversation so
  far; the client resends it on every turn.
- `course` — setup mode only. The course being configured, or `null` when
  revisiting setup to edit existing preferences.
- `mode` — omit (or any value other than `"reschedule"`) for setup mode;
  set to `"reschedule"` for the post-setup rescheduler.

**Setup mode response `200`:**
```json
{ "message": "Which days are you free to study?", "preferences": null }
```
Once the model has collected all required inputs, `preferences` is non-null:
```json
{
  "message": "You're set — Mon/Wed/Fri, 2 hrs/day, on-pace for CS 101.",
  "preferences": {
    "availableDays": ["Monday", "Wednesday", "Friday"],
    "dailyHours": 2,
    "courseModes": { "cs-101-abc123": "on-pace" }
  }
}
```
When `preferences` is returned, the backend saves it (course modes are merged
key-by-key, not replaced) in one transaction.

**Reschedule mode response `200`:**
```json
{
  "message": "Got it — pushing your plan out from July 5th.",
  "action": "reschedule",
  "preferenceUpdates": null,
  "rescheduleFromDate": "2026-07-05",
  "diff": { "oldTotal": 42, "newTotal": 40, "newRange": { "start": "2026-07-06", "end": "2026-09-01" } },
  "warnings": { "assessments": [], "fix": null }
}
```
`action` is one of:
- `"none"` — still gathering information; nothing changed.
- `"reschedule"` — the user described missed days; every unfinished concept is
  planned again from `today`. The model must still return `rescheduleFromDate`,
  but the planner doesn't use it: unfinished work from past days simply moves
  forward, and finished work is never touched.
- `"update_preferences"` — availability/hours/mode changed;
  `preferenceUpdates` (the full merged preferences object) is saved and the
  plan is rebuilt from `today`.

`diff` and `warnings` are only present when the plan was actually rebuilt.
`diff.oldTotal` counts the planned (unfinished) tasks before the rebuild and
`newTotal` after it. `warnings` has the shape returned by
[`GET /schedule/warnings`](#get-schedulewarningstoday). The preference change and
the rebuild are one transaction: if the plan can't be built, the preferences are
not saved either. The plan is read again after the model answers, so a task
finished while the model was thinking is kept.

**Errors:** `400` if `messages` is missing/empty/malformed, if `today` is
invalid, or (reschedule mode) if no preferences exist yet, no courses exist, or
no study day is selected. Provider errors use the statuses under
[AI provider errors](#ai-provider-errors). `500` — generic
`{ "error": "Chat failed." }` for anything unexpected; check the server logs.

---

## Preferences — `backend/src/routes/preferences.js`

### `GET /preferences`
**Response `200`:**
```json
{ "availableDays": ["Monday", "Wednesday", "Friday"], "dailyHours": 2, "courseModes": { "cs-101-abc123": "on-pace" } }
```
`courseModes` is read from each course's study mode.

**Errors:** `404` — `{ "error": "No preferences found." }` — before setup
has ever completed.

---

## Schedule — `backend/src/routes/schedule.js`

The schedule is made of two stores: the **plan** (work still to do) and
**finished work**. See `docs/DATABASE.md`. A rebuild replaces the plan and never
touches finished work.

### `GET /schedule`
Planned and finished tasks by date.

**Response `200`:**
```json
{
  "2026-07-06": [
    {
      "id": "3f1c…-uuid",
      "conceptName": "Dynamic arrays",
      "courseName": "CS 101",
      "courseId": "cs-101-abc123",
      "difficulty": 2,
      "minutes": 60,
      "completed": false
    }
  ]
}
```
Dates ascend and tasks follow their order in the day. `id` is the concept's
permanent ID, so it is the same after every rebuild. `minutes` is the time the scheduler plans
for it. A finished task
(`completed: true`) stays on the date it was planned for, which keeps the
calendar and course progress intact after a reschedule.

**Errors:** `404` — `{ "error": "No schedule found. Generate one first." }` when
nothing is planned or finished.

### `GET /schedule/warnings?today=`
Which upcoming assessments the saved plan can't cover, and what would fix it.

**Response `200`:**
```json
{
  "assessments": [
    { "courseId": "cs-101-abc123", "courseName": "CS 101", "type": "exam",
      "date": "2026-07-10", "description": "", "conceptCount": 12 }
  ],
  "fix": { "action": "increase_hours", "dailyHours": 3.5 }
}
```
- `assessments` lists, by date, each assessment after `today` for which some of
  its module's unfinished concepts are not planned between `today` and the day
  before it. `conceptCount` is how many. This also catches missed days. A module
  without its own dated assessment gets no warning.
- `fix` is `null` when nothing is affected. Otherwise `fix.action` is found by
  running the scheduler, not estimated:
  - `reschedule` — rebuilding at the current hours fits everything.
  - `increase_hours` — `dailyHours` (a multiple of 0.5, up to 12) is the smallest
    amount that fits everything.
  - `reduce_work` — even 12 h/day isn't enough. Add study days or focus on the
    most important concepts.
- With no preferences or no courses the response is `{ "assessments": [], "fix": null }`.

**Errors:** `400` if `today` is invalid.

### `POST /schedule/generate`
Rebuilds the plan from every course and the saved preferences: all unfinished
work is placed on available days starting `today`. Finished work is left alone.

**Request body:** `{ "today": "2026-07-06" }` (optional, see
[Today's date](#todays-date)).

**Response `200`:**
```json
{
  "ok": true,
  "taskCount": 42,
  "daysCount": 21,
  "warnings": { "assessments": [], "fix": null }
}
```
`taskCount` and `daysCount` describe the new plan (unfinished work only).
`warnings` has the shape returned by `GET /schedule/warnings`. Every unfinished
concept is placed; nothing is dropped. A concept longer than the daily hours still
gets a day to itself. If building the plan fails, the old plan stays.

**Errors:** `400` if no preferences exist, no courses exist, no available day is
a real weekday name, or `today` is invalid. `500` on any other failure.

### `PATCH /schedule/complete`
Marks one task finished, or not finished after all.

**Request body:** `{ "date": "2026-07-06", "taskId": "uuid", "today": "2026-07-06" }`

`taskId` is the concept ID from `GET /schedule`; the task is found by it, not by
`date`, because a rebuild may have moved it since the browser loaded the page.
`date` is required but only the presence is checked. `today` becomes the
finished date, and finished work counts against that day's hours when the plan is
rebuilt. Finishing an already finished task succeeds and changes nothing.

With `"completed": false` the task goes back into the plan, on the day and at the place it was
planned for. Doing that to an unfinished task succeeds and changes nothing.

**Response `200`:** `{ "ok": true }`

**Errors:** `400` if `date`/`taskId` missing or `today` is invalid. `404` —
`{ "error": "Task not found." }` — if the concept is neither planned nor finished.

### `PATCH /schedule/move`
Moves one unfinished task to the end of another day, today at the earliest. The next
rebuild plans it again. Body: `{ "taskId", "date", "today" }`. Answers `{ "ok": true }`,
`400` for a day that has passed or doesn't exist, and `404` when the task isn't planned.

---

## Courses — `backend/src/routes/courses.js`

### `GET /courses?today=`
Summaries of every saved course, for the course-management view.

**Response `200`:**
```json
[
  {
    "id": "cs-101-abc123",
    "name": "CS 101",
    "moduleCount": 6,
    "conceptCount": 34,
    "assessmentCount": 4,
    "assessments": [{ "type": "quiz", "date": "2026-07-10", "description": "" }],
    "nextAssessment": { "type": "quiz", "date": "2026-07-10", "description": "" },
    "createdAt": "2026-07-02T18:00:00.000Z",
    "confirmedAt": "2026-07-02T18:05:00.000Z"
  }
]
```
`assessments` lists every assessment of the course, past ones and ones without a real date
included, and `assessmentCount` is how many. One that covers several modules is there once.
`nextAssessment` is the soonest assessment across all of the course's modules
whose `date` is a real date, `today` or later, or `null` if there is none. Text
such as `TBD` and dates that don't exist are skipped. Returns `[]` when
no course has been added. `400` if `today` is invalid.

### `GET /courses/:id`
The full saved course, with what the course editor needs to save it again.

**Response `200`:**
```json
{
  "id": "cs-101-abc123",
  "name": "CS 101",
  "createdAt": "2026-07-02T18:00:00.000Z",
  "confirmedAt": "2026-07-02T18:05:00.000Z",
  "mode": "on-pace",
  "modules": [
    {
      "id": "6f0c…-uuid",
      "name": "Arrays",
      "concepts": [{ "id": "a41b…-uuid", "name": "Dynamic arrays", "difficulty": 2 }],
      "assessmentDates": [{ "type": "quiz", "date": "2026-07-10", "description": "" }]
    }
  ],
  "courseId": "cs-101-abc123",
  "version": "9f2c…",
  "dates": [
    { "id": "D1", "type": "quiz", "date": "2026-07-10", "description": "", "modules": ["6f0c…-uuid"] }
  ],
  "finishedIds": ["a41b…-uuid"],
  "files": [{ "name": "syllabus.pdf", "addedAt": "2026-07-02T18:00:00.000Z" }]
}
```
- `confirmedAt` is only present once the course has been reviewed and saved. `mode` is
  `"on-pace"`, `"ahead"` or `null`.
- `version` is a hash of the name, modules, topics, difficulty and dates. Finishing a
  topic or rebuilding the plan doesn't change it.
- `dates` lists each assessment once, with the modules it covers. Equal rows (`type`,
  `date` and `description`) in different modules are grouped; repeats within one module
  stay separate. The `D…` ids are only valid for this `version`.
- `finishedIds` are the concepts the student has finished.
- `files` are the names of the documents the course was read from, in the order they were
  added. Pasted text is called `Pasted text`. It is empty for a course from before names
  were kept, and isn't part of `version`.

**Errors:** `400` if `id` isn't a valid course id (letters, digits, `.`, `_`, `-`
only; same check as `DELETE /courses/:id`). `404` if the course doesn't exist.

### `PUT /courses/:id/outline`
Saves the whole course from the editor and updates the plan, in one transaction. Nothing
disappears unless the request lists it as removed.

**Request body** (up to 1 MB):
```json
{
  "version": "9f2c…", "today": "2026-07-06", "name": "CS 101",
  "modules": [
    { "id": "6f0c…-uuid", "name": "Arrays", "concepts": [
      { "id": "a41b…-uuid", "name": "Dynamic arrays", "difficulty": 2 },
      { "key": "new-1", "name": "Searching", "difficulty": 3 }] },
    { "key": "new-2", "name": "Graphs", "concepts": [] }
  ],
  "dates": [
    { "id": "D1", "type": "quiz", "date": "2026-07-12", "description": "", "modules": ["6f0c…-uuid", "new-2"] }
  ],
  "removedConcepts": [{ "id": "b52d…-uuid", "finished": false }],
  "removedDates": [],
  "newFiles": ["week5-slides.pdf"]
}
```
- Each module, concept and date has either its stored `id` or, when new, a `key` that is
  unique in the request. `dates[].modules` uses those ids and keys.
- Concepts matched by `id` keep their progress when renamed, reordered or moved.
- Every stored concept must be in `modules` or `removedConcepts`, and every stored date in
  `dates` or `removedDates`. `finished` says whether the student saw the concept as finished.
- A date needs at least one module. It is `null`, a real `YYYY-MM-DD` date, or the text
  already stored for that date, such as `TBD`.
- `newFiles` is optional: names to add to the course's `files`.
- The first save sets `confirmedAt`.

**Response `200`:**
```json
{ "course": { }, "plan": "updated", "warnings": { "assessments": [], "fix": null } }
```
`course` is the same as from `GET /courses/:id`. `plan` is `updated`, `unchanged` (nothing
that affects the plan changed) or `needs_setup` (saved, but there are no study days yet).
`warnings` is the same as from `GET /schedule/warnings`.

**Errors:** nothing is saved for any of these.
- `400`: the course id or `today` is invalid, or a rule above is broken.
- `404`: the course doesn't exist.
- `409`: `version` is out of date, or a concept sent as `finished: false` has been finished
  since. Load the course again.
- `413`: the body is over 1 MB.

### `POST /courses/:id/files/preview`
Reads one document and suggests what it would add to the editor's unsaved draft. Stores
nothing: the chosen suggestions are sent with the next `PUT /courses/:id/outline`.

**Request:** `multipart/form-data`

| Field | Type | Required | Notes |
|---|---|---|---|
| `syllabus` | file (PDF) | One of `syllabus`, `images` or `syllabusText` | Up to 20 MB. The first of the three that is sent is used |
| `images` | 1 to 8 files (PNG, JPEG or WebP) | | Photos of one document, in order. Up to 12 MB together, and 20 MB each |
| `syllabusText` | string | | Pasted text, up to 1 MB |
| `outline` | string | Yes | The kept parts of the draft as JSON, up to 1 MB |

```json
{ "modules": [{ "key": "6f0c…-uuid", "name": "Arrays", "concepts": [{ "key": "a41b…-uuid", "name": "Dynamic arrays" }] }],
  "dates": [{ "key": "D1", "type": "final", "date": "TBD", "description": "", "modules": ["6f0c…-uuid"] }] }
```
A `key` is a stored id or the editor's own `new-…` key. Names can be blank and a date can
have no modules, because a draft may be half finished.

**Response `200`:**
```json
{
  "fileNames": ["week5-slides.pdf"],
  "fromImages": false,
  "unreadableImages": [],
  "matched": [{ "name": "Growable arrays", "concept": "a41b…-uuid" }],
  "modules": [{ "key": "add-1", "name": "Graphs" }],
  "concepts": [{ "module": "add-1", "name": "Breadth-first search", "difficulty": 4, "alsoIn": null }],
  "dates": [
    { "kind": "conflict", "key": "D2", "date": "2027-02-17", "type": "midterm", "description": "Midterm exam", "typeDiffers": false },
    { "kind": "fill", "key": "D1", "date": "2027-05-08", "modules": ["6f0c…-uuid"], "type": "final", "description": "", "typeDiffers": false },
    { "kind": "new", "type": "quiz", "date": null, "description": "Quiz 4", "modules": ["add-1"], "sameDayAs": null }
  ],
  "matchedDates": [{ "key": "D2", "type": "quiz", "date": null, "description": "Quiz 4" }]
}
```
- `fromImages` and `unreadableImages` are as for `POST /upload`, and `fileNames` leaves the
  unreadable ones out.
- `matched` pairs a topic's name in the file with the concept the course already has for it.
  It is for information only.
- `modules` and `concepts` are new. `alsoIn` is another module that has a concept with that
  name. `add-…` keys are only valid in this response.
- `conflict`: the file gives another day for a date that has one. `fill`: it gives a day for
  a date without one. Several can fill one `key`, for different modules. `modules` is empty
  when the date covers several and the file didn't say which. `new`: an assessment the course
  doesn't have. `sameDayAs` is an existing one of the same type on the same day.
- `type` and `description` are always what the file says. The editor shows them when they
  differ from the student's, because a wrong match would otherwise give one assessment the day
  of another. `typeDiffers` is true when both types are known and differ; the editor then
  leaves a `fill` unticked.
- `matchedDates` lists the dates that were matched to `key` and change nothing, but which the
  file names differently: its type or description isn't blank and isn't the one of `key`.
  `date` is the file's day, or `null`. It is for information only.
- Nothing in the response can remove or rename anything.

**Errors:** nothing is stored in any case.
- `400`: as for `POST /upload`, or the course id or `outline` is invalid.
- `404`: the course doesn't exist. The AI is not called.
- `413`: the file, photos, text or outline is too big.
- Provider errors use the statuses under [AI provider errors](#ai-provider-errors).

### `DELETE /courses/:id?today=`
Deletes a course and keeps everything else consistent. One transaction:
- Deletes the course with its modules, concepts, plan and **finished work**.
  Its study mode goes with it.
- Rebuilds the plan from the remaining courses starting `today`, keeping their
  finished work (see `docs/DATABASE.md`). If the rest can't be planned (no
  preferences, no study day) the delete still stands and the plan is left as it was.

**Response `200`:** `{ "ok": true }`

**Errors:** `400` if `id` isn't a valid course id or `today` is invalid.
`404` if the course doesn't exist.

---

## Settings — `backend/src/routes/settings.js`

API keys are never returned; `hasKey` says whether one is available.

### `GET /settings`
**Response `200`:**
```json
{
  "provider": "ollama",
  "ready": true,
  "providers": [
    {
      "id": "ollama",
      "label": "Local (Ollama)",
      "keyMode": "none",
      "hasKey": false,
      "urlEditable": true,
      "baseUrl": "http://localhost:11434",
      "model": "some-model"
    }
  ]
}
```
`provider` is `null` until one is chosen, in Settings or in the environment. An install that only
sets `GEMINI_API_KEY`, which used to be the only provider, counts as having chosen Gemini.
`providers` lists all seven. `keyMode` is `required`, `optional` or `none`.
`ready` means the active provider has the key, URL and model it needs; it doesn't
contact the provider.

### `PUT /settings`
Saves one provider's values and makes it the active provider.

**Request:** `{ "provider": "ollama", "apiKey": "…", "baseUrl": "…", "model": "…" }`.
Omitted fields and a blank `apiKey` keep their saved values. Changing `baseUrl`
to another host removes the saved key.

**Response:** same as `GET /settings`. `400` if the provider is unknown, a
required value is missing or the URL is invalid; nothing is saved.

### `POST /settings/models`
Lists a provider's models using unsaved form values, so it also works as a
connection test. Saves nothing.

**Request:** `{ "provider": "ollama", "apiKey": "…", "baseUrl": "…" }`.

**Response `200`:** `{ "models": ["a", "b"] }`

---

## Your data — `backend/src/routes/data.js`

See what is stored, export it, import a file and delete everything. The export
file's layout is in `docs/DATABASE.md`.

These routes have their own JSON parser with a 10 MB limit; the other routes accept up to
1 MB. `POST` bodies must be `application/json`. Responses carry `Cache-Control: no-store`, so the browser
doesn't keep a copy of an export.

### `GET /data`
What is stored and where.

**Response `200`:**
```json
{
  "folder": "/Users/sam/StudyOS/backend/data",
  "inDocker": false,
  "files": [{ "name": "studyos.db", "bytes": 122880 }, { "name": "settings.json", "bytes": 312 }],
  "counts": { "courses": 3, "concepts": 84, "finished": 31 },
  "environmentKeys": ["Google Gemini"]
}
```
- `files` lists only what exists. Files from before the database (`courses/`,
  `preferences.json`, `schedule.json`) appear if they are still there. `courses/`
  is one entry, with `0` bytes if it can't be read.
- `environmentKeys` names the providers whose API key comes from the environment,
  which deleting can't remove. The keys themselves are never returned.

### `GET /data/export`
**Response `200`:** the export file. Its layout is in `docs/DATABASE.md`. Exports also have
these fields, each left out when there is nothing in it (older exports have none of them):

| On | Field |
|---|---|
| a topic | `notes`: text |
| a topic | `guide`: `{ summary, keyIdeas, example, mistakes, questions: [{ question, answer }] }` |
| a topic | `cards`: `[{ kind, front, back, createdOn, dueOn, intervalDays, ease, reps, lapses, reviews: [{ reviewedOn, rating }] }]` |
| a course | `grades`: `{ target, items: [{ name, weight, score, maxScore }] }` |
| a course | `sessions`: `[{ startedAt, studiedOn, seconds, topic }]`, where `topic` is `[module index, topic index]` or `null` |
| the file | `todos`: `[{ id, title, dueOn, dueTime, courseId, doneOn, createdAt }]` |
| the file | `sessions`: study time without a course, `[{ startedAt, studiedOn, seconds }]` |

### `POST /data/import/preview`
Checks a file and summarises it. Writes nothing.

**Request body:** `{ "file": { /* the export file */ } }`

**Response `200`:**
```json
{
  "exportedAt": "2026-12-12T22:40:00.000Z",
  "hasPreferences": true,
  "courses": [
    { "id": "cs-101-abc123", "name": "CS 101", "conceptCount": 34, "finishedCount": 5, "status": "new" }
  ]
}
```
`status` is `already_here` when a stored course has the same ID, `same_name` when
only the name matches (ignoring case and outer spaces), otherwise `new`.

### `POST /data/import`
Checks the file again, then imports it in one transaction.

**Request body:**
```json
{
  "mode": "add",
  "file": { "app": "studyos" },
  "courseIds": ["cs-101-abc123"],
  "includeFinished": false,
  "today": "2026-12-12"
}
```
- `mode: "add"` adds the courses in `courseIds`, each with its notes, guides, recall
  cards, grades and to-dos. Everything already stored is unchanged, except that a to-do
  that lost its course gets it back. The file's hours and planned dates are ignored. So
  is its learning history unless `includeFinished` is `true`: finished work, study
  sessions, and the schedule and reviews of recall cards, which start as new on
  `today`. All unfinished work is replanned from `today`. To-dos and sessions without a
  course are not added.
- `mode: "replace"` replaces everything stored except the AI settings with the
  file's data. The plan is restored as exported, not rebuilt. `courseIds` and
  `includeFinished` are ignored.

**Response `200`:** `{ "courseCount": 1, "planned": true }`. `planned` is `false`
when setup still has to be finished: there are no study days, or, after a replace,
some unfinished work in the file has no planned date.

**Errors (both import routes):** `400` if the file isn't a StudyOS export, comes
from a newer version or has an unusable value (the message names the course), or
the request isn't valid JSON. `413` if it is over 10 MB. Importing also returns
`400` for an unknown `mode`, an invalid `today`, or, when adding, if `courseIds` is
empty or has a course that isn't in the file or is already stored. Nothing is
changed after an error.

### `DELETE /data`
Deletes every course with all that belongs to it, to-dos, study time, study hours, `settings.json` (with
its saved API keys) and the JSON files older versions left. Safe to repeat.

**Response `200`:** `{ "ok": true }`

**Errors:** `500` if a file couldn't be removed. The message names each one; the
database and the other files have still been cleared.

---

## Topics — `backend/src/routes/topics.js`

One topic of a course, with the student's notes and the help the AI gives with it. A topic is
called a concept in other routes, and its ID is the same there. Every route with an `:id`
answers `404` when there is no such topic.

### `GET /topics`
Every topic, for search, by course and then in course order.

**Response `200`:** `[{ "id": "uuid", "name": "Sorting", "courseId": "cs-101-abc123", "courseName": "CS 101", "status": "planned" }]`

### `GET /topics/:id`
**Response `200`:**
```json
{
  "id": "3f1c…-uuid",
  "name": "Sorting",
  "difficulty": 3,
  "minutes": 90,
  "courseId": "cs-101-abc123",
  "courseName": "CS 101",
  "moduleName": "Arrays",
  "status": "finished",
  "plannedOn": "2026-07-06",
  "finishedOn": "2026-07-08",
  "notes": "Merge sort is stable.",
  "notesRevision": "2026-07-06T14:02:11.120Z",
  "guide": null,
  "secondsStudied": 2700,
  "neighbors": { "previous": { "id": "a41b…-uuid", "name": "Dynamic arrays" }, "next": null }
}
```
- `status` is `planned`, `finished` or `unplanned`. `plannedOn` is `null` only when unplanned, and
  a finished topic keeps the day it was planned for.
- `minutes` is the time the plan allows. `secondsStudied` adds up the topic's focus sessions.
- `notes` is `""` when there are none. `guide` is what `POST /topics/:id/guide` returned last.
- `neighbors` are the topics before and after it in the course, also across modules.

### `PUT /topics/:id/notes`
Replaces the notes. Blank notes are removed.

**Request body:** `{ "notes": "Merge sort is stable.", "revision": "2026-07-06T14:02:11.120Z" }`.
`notes` has at most 50,000 characters. `revision` is optional: the `notesRevision` the caller
last saw, `null` when there were no notes.

**Response `200`:** `{ "ok": true, "revision": "2026-07-06T14:05:40.003Z" }`. `400` if `notes`
isn't text or is too long. `409` if the notes changed since `revision`, with what is stored now:
`{ "error": "…", "notes": "…", "revision": "…" }`.

### `POST /topics/:id/guide`
Asks the AI for a study guide and stores it in place of the old one, which stays if this fails.
Takes no body. Of several requests for one topic, only the last is kept; the others get `409`.

**Response `200`:**
```json
{
  "summary": "string",
  "keyIdeas": ["string"],
  "example": "string",
  "mistakes": ["string"],
  "questions": [{ "question": "string", "answer": "string" }]
}
```
`mistakes` can be empty; the other lists can't. The strings are plain text.

### `POST /topics/:id/cards/suggest`
Asks the AI for recall cards that differ from the ones the topic has. Takes no body and stores
nothing: the ones the student picks go to `POST /cards`, whose limits they already meet.

**Response `200`:** `{ "cards": [{ "front": "string", "back": "string" }] }`

### `POST /topics/:id/check`
Asks the AI how good an explanation from memory is. Stores nothing.

**Request body:** `{ "answer": "It puts things in order." }`, 1 to 10,000 characters.

**Response `200`:**
```json
{ "verdict": "partial", "right": ["string"], "missing": ["string"], "tip": "string" }
```
`verdict` is `solid`, `partial` or `off`. Both lists can be empty.

**Errors (guide, cards and check):** [AI provider errors](#ai-provider-errors), and `400` for a
blank or too long `answer`.

<!-- end: Topics -->

---

## Recall — `backend/src/routes/cards.js`

### `GET /cards/queue?today=2026-12-29&limit=20`

Returns cards due through the student's local `today`, oldest day first. Courses
take turns within a day. `limit` is a positive whole number and defaults to 20.
`due` counts all due cards before the limit. `nextDue` is the first date after
today with a card scheduled, or `null` when there is none.

```json
{
  "due": 1,
  "cards": [{
    "id": "9c21…", "kind": "topic",
    "front": "Explain \"Recursion\" from memory.", "back": "Start with the base case.",
    "conceptId": "a41b…", "conceptName": "Recursion",
    "courseId": "cs101", "courseName": "CS 101", "dueOn": "2026-12-29",
    "reps": 0, "lapses": 0,
    "intervals": { "again": "1 day", "hard": "1 day", "good": "1 day", "easy": "3 days" }
  }],
  "nextDue": "2026-12-31"
}
```

Reading the queue creates one `topic` card per finished topic that lacks one.
It is first due the day after completion. Its question uses the current name and
its answer uses the latest notes, or `""`. Reopening the topic hides both kinds
of card, including their future dates, until it is finished again.

### `POST /cards/:id/review`

Send `{ "rating": "good", "today": "2026-12-29", "seen": { "reps": 0, "lapses": 0, "dueOn": "2026-12-29" } }`.
Ratings are `again`, `hard`, `good` and `easy`. A review updates the schedule and
returns the saved card (below) with fresh `intervals` labels.

The optional `seen` object carries all three values from the queue or last
review response. The saved card includes the `rating` that was recorded. If any
`seen` value has changed and the request repeats that committed rating, the
server returns the current card without recording another review. If the rating
is different, it returns `409` with `{ "error": "This card was already rated." }`
and the current card, including the committed `rating`. Retry a lost response
with the same `seen`. After `again`, the card is due tomorrow and the client puts
it last in this session, using the returned values for the next rating. Without
`seen`, every rating counts as another review.

### `GET /cards?conceptId=…`

Returns a list of the topic's own question and answer cards in insertion order.
Each saved card has this shape.

```json
{
  "id": "4eb1…", "conceptId": "a41b…", "kind": "card",
  "front": "What stops a recursive call?", "back": "The base case.",
  "createdOn": "2026-12-29", "dueOn": "2026-12-29",
  "intervalDays": 0, "ease": 2.5, "reps": 0, "lapses": 0
}
```

### `POST /cards`

Send `{ "conceptId": "a41b…", "cards": [{ "front": "Question", "back": "Answer" }], "today": "2026-12-29" }`.
Adds 1 to 50 cards together and returns the saved list with `201`. Each side
must be a nonblank string of 1 to 2,000 characters. New questions are due
today and appear in recall once the topic is finished.

### `PATCH /cards/:id` and `DELETE /cards/:id`

Send `{ "front": "Question", "back": "Answer" }` to replace both sides and
receive the saved card. Editing preserves the schedule and history. Deletion
removes the card and its reviews and returns `{ "ok": true }`.

All routes return `404` for an unknown topic or card and `400` for invalid
input, including an attempt to edit or delete an automatic topic card.

<!-- end: Recall -->

---

## Focus sessions — `backend/src/routes/sessions.js`

Time spent studying. A session belongs to a topic, to a course, or to neither. It stays when
its topic is removed, and goes when its course is deleted.

### `POST /sessions`
**Request body:**
```json
{
  "conceptId": "uuid",
  "courseId": null,
  "startedAt": "2026-07-06T15:30:00.000Z",
  "seconds": 1500,
  "today": "2026-07-06"
}
```
- `conceptId` and `courseId` can each be `null`. With a `conceptId`, the course is that
  topic's, and `courseId` is ignored.
- `seconds` is a whole number from 1 to 43200 (12 hours).
- `today` (see [Today's date](#todays-date)) is the day the time counts for. The focus timer
  sends the day it was started, so studying past midnight counts for one day.
- A session with the same start, topic and course as a stored one is the same session. It isn't
  stored again, and the answer is the stored one, so a request can be repeated safely.

**Response `201`:**
```json
{
  "id": "uuid",
  "courseId": "cs-101-abc123",
  "conceptId": "uuid",
  "startedAt": "2026-07-06T15:30:00.000Z",
  "studiedOn": "2026-07-06",
  "seconds": 1500
}
```

**Errors:** `400` for an unusable value. `404` if the topic or course doesn't exist.

### `GET /sessions?from=2026-07-01&to=2026-07-31`
The sessions of these days, both included, in the order they started and shaped as above.
Either day can be left out.

**Errors:** `400` if a day isn't a real date.

### `DELETE /sessions/:id`
**Response `200`:** `{ "ok": true }`

**Errors:** `404` if there is no such session.

<!-- end: Focus sessions -->

---

## To-dos — `backend/src/routes/todos.js`

Homework and other dated work that sits beside the study plan. A to-do may belong
to a course; deleting the course keeps the to-do and clears the course.

A time is `HH:MM` in 24-hour form. A time needs a day. Titles are 1 to 300
characters after trimming. `today` is the student's local date (see "Today's date").

Each to-do is:

```json
{
  "id": "3c1e…-uuid",
  "title": "Lab report",
  "dueOn": "2026-07-08",
  "dueTime": "17:00",
  "courseId": "bio",
  "courseName": "BIO 110",
  "doneOn": null,
  "createdAt": "2026-07-06T12:00:00.000Z"
}
```

`dueOn`, `dueTime`, `courseId`, `courseName` and `doneOn` are `null` when they do
not apply.

### `GET /todos?today=`
Open to-dos, and those finished today or in the seven days before it. Ordered by
day (undated last), then time (untimed last), then age.

**Response `200`:** a list of to-dos.

**Errors:** `400` if `today` is not a real date.

### `POST /todos`
**Request:** `{ "title", "dueOn", "dueTime", "courseId", "today" }`. `dueOn`,
`dueTime` and `courseId` may be omitted or `null`.

**Response `201`:** the saved to-do.

**Errors:** `400` for a bad title, day or time, or a time without a day; `404` if
the course does not exist.

### `PUT /todos/:id`
Puts a deleted to-do back with the same id. Used to undo a delete.

**Request:** `{ "title", "dueOn", "dueTime", "courseId", "doneOn", "createdAt", "today" }`.
`doneOn` is the original completion day, or `null` if it was still open. The
same request can be repeated: if that id is already stored, the saved to-do is
returned unchanged.

**Response `200`:** the saved to-do.

**Errors:** `400` for a bad id, title, day, time, completion day or `createdAt`, or a
time without a day; `404` if the course does not exist.

### `PATCH /todos/:id`
Any of `title`, `dueOn`, `dueTime`, `courseId`, or `{ "done": true|false, "today" }`.
`done: true` sets `doneOn` to `today`; `done: false` clears it. Clearing the day
also clears the time.

**Response `200`:** the updated to-do.

**Errors:** `400` for bad input; `404` if the to-do or the course does not exist.

### `DELETE /todos/:id`
**Response `200`:** `{ "ok": true }`.

**Errors:** `404` if the to-do does not exist.

<!-- end: To-dos -->

---

## Grades — `backend/src/routes/grades.js`

### `GET /grades`
Returns the saved target, grade items and standing for every course.

**Response `200`:**
```json
[
  {
    "courseId": "cs-101-abc123",
    "courseName": "CS 101",
    "target": 90,
    "items": [
      { "id": "8a1c…-uuid", "name": "Midterm", "weight": 50, "score": 48, "maxScore": 50 },
      { "id": "9b2d…-uuid", "name": "Final", "weight": 50, "score": null, "maxScore": 100 }
    ],
    "standing": {
      "current": 96,
      "gradedWeight": 50,
      "totalWeight": 100,
      "lowest": 48,
      "highest": 98,
      "needed": 84
    }
  }
]
```
- `current` is the weighted percentage over graded items (`score` not `null`), or `null` when
  nothing with positive weight is graded.
- `lowest` and `highest` are the final percentages if all remaining weighted items score 0% or
  100% (scaled over `totalWeight`).
- `needed` is the average percentage required on the remaining weighted items to reach `target`,
  clamped at `0` when the target is already guaranteed, or `null` when there is no target or
  nothing weighted is left.

### `PUT /grades/:courseId`
Replaces a course's target and grade items in one transaction, keeping existing item IDs.

**Request body:**
```json
{
  "target": 90,
  "items": [
    { "id": "8a1c…-uuid", "name": "Midterm", "weight": 50, "score": 48, "maxScore": 50 },
    { "name": "Final", "weight": 50, "score": null, "maxScore": 100 }
  ]
}
```
- `target` is `null` or a number from `0` to `100`.
- Each item needs a non-empty `name`, `weight` from `0` to `100`, `maxScore` above `0`, and
  `score` either `null` or `>= 0` (extra credit may exceed `maxScore`).
- Existing `id`s that belong to this course are preserved; new or duplicated ones receive a new UUID.

**Response `200`:** the updated course entry, in the same shape as `GET /grades`.

**Errors:** `400` if `courseId` or any field is invalid; `404` if the course does not exist.

<!-- end: Grades -->

---

## Insights — `backend/src/routes/insights.js`

### `GET /insights?today=`
Study time, finished topics and recall through the student's local `today`.
This read works before setup and does not create cards or change the plan.

**Response `200`**

| Field | Shape | What counts |
|---|---|---|
| `week` | `{ seconds, previousSeconds, topics, reviews }` | Sunday through today, as in Schedule. `previousSeconds` covers the full preceding Sunday through Saturday. |
| `days` | `[{ date, seconds, topics, reviews }]` | All 182 days ending today, oldest first, including days with zero activity. Time uses the day studied, topics the day finished and reviews the day rated. |
| `courses` | `[{ courseId, courseName, seconds, topicsDone, topicsTotal }]` | All courses, most time first. Time without a course still counts in `days` and `week`. |
| `recall` | `{ reviews, remembered, due7: [{ date, count }] }` | All reviews. `remembered` is the fraction rated hard, good or easy (0 to 1), or `null` without reviews. |
| `pace` | `{ ratio, topics }` | Total seconds recorded divided by total planned seconds for finished topics with at least five minutes recorded each. `topics` counts qualifying topics. `ratio` is `null` below three. |
| `weakest` | `[{ conceptId, conceptName, courseId, courseName, lapses }]` | Up to five topics with misses, most first, summing lapses across each topic's cards. |
| `streak` | `{ current, best }` | Consecutive active study days across the full history. A session, finish or review counts the day once. Empty days off and an empty today do not break the streak. Without saved study days, every weekday and weekend day counts. |

`due7` starts today and includes the next six days, even those with no cards.
Overdue cards count today. Reopened topics stay out of the forecast. A finished
topic without its automatic card counts from the day after it was finished,
just as it will when the student opens Recall.

**Errors** — `400` for an invalid `today` (see [Today's date](#todays-date)).

<!-- end: Insights -->

---

## Calendar feed — `backend/src/routes/calendar.js`

### `GET /calendar/studyos.ics?include=plan,exams,todos`
Returns an RFC 5545 iCalendar feed (`text/calendar; charset=utf-8`) for subscribing from
local calendar apps or importing as a `.ics` file.

- `include` — optional comma-separated list of `plan`, `exams`, and `todos`. Defaults to all
  three; an empty string returns an empty calendar. Unknown names return `400`.
- `download` — pass `download=1` to receive `Content-Disposition: attachment; filename="studyos.ics"`.
- Plan days and assessments with real dates are all-day events; an assessment covering several
  modules appears once. Open dated to-dos are all-day events, or floating local-time events
  when a `dueTime` is set.

<!-- end: Calendar feed -->

---

## AI provider errors

`/upload`, `/courses/:id/files/preview`, `/chat`, `/settings/models`, `/topics/:id/guide`,
`/topics/:id/cards/suggest` and `/topics/:id/check` return these with a message that is safe
to show:

| Status | Meaning |
|---|---|
| `400` | Settings problem (no provider, key, URL or model), a model that can't read photos, or the text is too long |
| `429` | The provider's rate limit was reached |
| `502` | The provider can't be reached, failed, or gave an unusable answer |
