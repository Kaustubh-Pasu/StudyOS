# API.md — StudyOS

Load this file when writing or consuming any backend route.

All routes are mounted at the root by `backend/src/index.js` — there is no
`/api` prefix. There is no authentication; every route is open (this is a
personal, local, single-user tool). All responses are JSON. All error
responses have the shape `{ "error": "message" }`.

---

## Upload — `backend/src/routes/upload.js`

### `POST /upload`
Parse a syllabus and create a new course.

**Request:** `multipart/form-data`

| Field | Type | Required | Notes |
|---|---|---|---|
| `courseName` | string | No | Defaults to `"Untitled Course"` |
| `syllabus` | file (PDF) | One of `syllabus` / `syllabusText` required | Parsed with `pdf-parse` |
| `syllabusText` | string | | Raw pasted syllabus text |

**Response `200`:**
```json
{
  "courseId": "cs-101-abc123",
  "id": "cs-101-abc123",
  "name": "CS 101",
  "createdAt": "2026-07-02T18:00:00.000Z",
  "modules": [
    {
      "name": "Arrays",
      "concepts": [{ "name": "Dynamic arrays", "difficulty": 2 }],
      "assessmentDates": [{ "type": "quiz", "date": "2026-07-10", "description": "" }]
    }
  ],
  "flaggedModules": ["Arrays"]
}
```
`flaggedModules` lists the names of any modules that came back with zero
concepts — the frontend uses this to decide whether to route to the
supplement-upload flow.

**Errors:** `400` if neither a file nor `syllabusText` is provided, or the
text is empty. Provider errors use the statuses under
[AI provider errors](#ai-provider-errors); `500` if the file write fails.

---

### `PATCH /upload/confirm/:courseId`
Save the user's edited module/concept list (after review) back to the course
file, and stamp `confirmedAt`.

**Request body:**
```json
{ "modules": [ /* same shape as above */ ] }
```

**Response `200`:** `{ "ok": true }`

**Errors:** `400` if `modules` is not an array. `404` if the course doesn't
exist. `500` on write failure.

---

### `POST /upload/supplement`
Re-parse supplemental material (a textbook excerpt, notes) scoped to a set
of flagged modules, and merge any newly-found concepts back into the course.
Only replaces modules that currently have zero concepts.

**Request:** `multipart/form-data`

| Field | Type | Required | Notes |
|---|---|---|---|
| `courseId` | string | Yes | |
| `moduleNames` | string | Yes | JSON-stringified array of module names to target |
| `syllabus` | file (PDF) | One of `syllabus` / `syllabusText` required | |
| `syllabusText` | string | | |

**Response `200`:** Same shape as `POST /upload` (full course object +
`flaggedModules`). The frontend loops this endpoint until `flaggedModules`
is empty, then proceeds to review.

**Errors:** `400` for missing/invalid fields or empty material. `404` if the
course doesn't exist. `500` on parse/write failure.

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
When `preferences` is returned, the backend merges it into the existing
`preferences.json` (course modes are merged key-by-key, not replaced) and
writes it atomically.

**Reschedule mode response `200`:**
```json
{
  "message": "Got it — pushing your plan out from July 5th.",
  "action": "reschedule",
  "preferenceUpdates": null,
  "rescheduleFromDate": "2026-07-05",
  "diff": { "oldTotal": 42, "newTotal": 40, "newRange": { "start": "2026-07-02", "end": "2026-09-01" } }
}
```
`action` is one of:
- `"none"` — still gathering information; nothing changed.
- `"reschedule"` — the user described missed days; the schedule is
  regenerated from `rescheduleFromDate` (or today, if not given).
- `"update_preferences"` — availability/hours/mode changed;
  `preferenceUpdates` (the full merged preferences object) is persisted and
  the schedule is regenerated from today.

`diff` is only present when the schedule was actually regenerated.

**Errors:** `400` if `messages` is missing/empty/malformed, or (reschedule
mode only) if no `preferences.json` exists yet. Provider errors
use the statuses under [AI provider errors](#ai-provider-errors). `500` —
generic `{ "error": "Chat failed." }` for anything unexpected; check the server
logs.

> Concurrent `POST /chat` calls can race on the read-modify-write of the
> schedule/preferences files. Acceptable for a local single-user app.

---

## Preferences — `backend/src/routes/preferences.js`

### `GET /preferences`
**Response `200`:**
```json
{ "availableDays": ["Monday", "Wednesday", "Friday"], "dailyHours": 2, "courseModes": { "cs-101-abc123": "on-pace" } }
```
**Errors:** `404` — `{ "error": "No preferences found." }` — before setup
has ever completed.

---

## Schedule — `backend/src/routes/schedule.js`

### `GET /schedule`
**Response `200`:** the full `schedule.json` (see `docs/DATABASE.md`).

**Errors:** `404` — `{ "error": "No schedule found. Generate one first." }`

### `POST /schedule/generate`
Builds a fresh schedule from every course in `backend/data/courses/` and the
saved preferences, and writes it to `schedule.json`.

**Response `200`:** `{ "ok": true, "taskCount": 42, "daysCount": 21 }`

**Errors:** `400` if no `preferences.json` or no courses exist yet. `500` on
write failure.

### `PATCH /schedule/complete`
Marks one task complete.

**Request body:** `{ "date": "2026-07-06", "taskId": "uuid" }`

**Response `200`:** `{ "ok": true }`

**Errors:** `400` if `date`/`taskId` missing. `404` if there's no schedule,
no tasks on that date, or no matching `taskId`.

---

## Courses — `backend/src/routes/courses.js`

### `GET /courses`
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
    "nextAssessment": { "type": "quiz", "date": "2026-07-10", "description": "" },
    "createdAt": "2026-07-02T18:00:00.000Z",
    "confirmedAt": "2026-07-02T18:05:00.000Z"
  }
]
```
`nextAssessment` is the soonest assessment across all of the course's modules
whose `date` is today or later, or `null` if there is none. Returns `[]` if
`backend/data/courses/` doesn't exist yet (no courses added).

### `GET /courses/:id`
The full saved course JSON — `modules` (with `concepts` and
`assessmentDates`), for screens that need more than the `GET /courses`
summary (e.g. the dashboard's upcoming-assessment computation).

**Response `200`:** the course object, same shape as one `courses/<id>.json`
file (see `docs/DATABASE.md`).

**Errors:** `400` if `id` contains `/`, `\`, or `..` (path traversal guard,
same as `DELETE /courses/:id`). `404` if the course doesn't exist.

### `DELETE /courses/:id`
Deletes a course and keeps everything else consistent:
- Removes `courses/<id>.json`.
- Drops the course's entry from `preferences.courseModes` (if preferences
  exist).
- Regenerates `schedule.json` from the remaining courses (preserving
  already-completed tasks — see `docs/DATABASE.md`), or deletes
  `schedule.json` if no courses remain.

**Response `200`:** `{ "ok": true }`

**Errors:** `400` if `id` contains `/`, `\`, or `..` (path traversal guard).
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

## AI provider errors

`/upload`, `/upload/supplement`, `/chat` and `/settings/models` return these with
a message that is safe to show:

| Status | Meaning |
|---|---|
| `400` | Settings problem (key, URL or model), or the text is too long |
| `429` | The provider's rate limit was reached |
| `502` | The provider can't be reached, failed, or gave an unusable answer |
