# AI_PROMPTS.md — StudyOS

Load this file when working on syllabus parsing, the setup chat, or the
rescheduler.

---

## Rules

- All Gemini calls live in `backend/src/services/gemini.js`. No other file
  imports `@google/generative-ai`.
- Model is `gemini-2.5-flash` by default, overridable via the
  `GEMINI_MODEL` env var — never hardcode a model name outside the four
  `getGenerativeModel` call sites (one each in `parseSyllabus`,
  `parseModuleSupplement`, `chatSetup`, and `chatReschedule`, below).
- Every prompt instructs Gemini to return **only** raw JSON — no markdown
  fences, no prose. Responses are still defensively parsed (see "Extracting
  JSON" below) because models don't always comply.
- Every entry point (`parseSyllabus`, `parseModuleSupplement`, `chatSetup`,
  `chatReschedule`) validates the parsed JSON against a hand-written shape
  check. If parsing or validation fails, it retries **once** with a
  shorter, stricter prompt. If the retry also fails, the error propagates
  up to the route handler, which returns a `500`.

---

## Extracting JSON from a response

`extractJSON()` tries, in order: parse the trimmed text as-is; strip
` ```json ` / ` ``` ` fences and parse; regex out the outermost `{...}`
object and parse. It throws if none of those succeed. Every Gemini call
routes its response through this before validating.

---

## 1. Syllabus parsing — `parseSyllabus(syllabusText)`

**Called from:** `POST /upload`.

**Input:** raw syllabus text (pasted, or extracted from a PDF via
`pdf-parse`).

**Output contract** (`SCHEMA` in `gemini.js`):
```json
{
  "modules": [
    {
      "name": "string",
      "concepts": [{ "name": "string", "difficulty": 1 }],
      "assessmentDates": [{ "type": "quiz|exam|midterm|final|assignment", "date": "YYYY-MM-DD or null", "description": "string" }]
    }
  ]
}
```

**Prompt rules given to Gemini:**
- `difficulty` must be an integer 1–5.
- Dates must be `YYYY-MM-DD` or `null` if not found.
- Include every module and concept it can identify.
- `assessmentDates` may be an empty array.

`validate()` then checks every module has a `name` and a `concepts` array,
and clamps any out-of-range/non-integer `difficulty` into `[1, 5]` (default
`3`) rather than rejecting the whole response over one bad field.

**Retry prompt:** a much shorter version — "RETURN ONLY RAW JSON... Required
schema (follow exactly): ..." — used only if the first response fails to
parse or validate.

---

## 2. Module supplement — `parseModuleSupplement(moduleNames, supplementText)`

**Called from:** `POST /upload/supplement`, when one or more modules parsed
with zero concepts (e.g. the syllabus just listed textbook chapter
numbers).

**Input:** the list of flagged module names to target, plus supplemental
material text (textbook excerpt, notes).

**Output contract:** same `SCHEMA` shape as syllabus parsing, but scoped —
the prompt instructs Gemini to return *only* the named target modules (by
exact name), with `assessmentDates` always empty (assessment dates come
from the original syllabus, not supplemental material). `validateSupplement`
is slightly looser than the main validator: a missing `concepts` array is
coerced to `[]` instead of throwing, since "we found nothing" is a valid
outcome.

The route merges the result back in: a module is only overwritten if it
currently has zero concepts *and* the supplement found at least one — so a
supplement pass never clobbers concepts that were already extracted.

**Retry prompt:** same shortened pattern as syllabus parsing.

---

## 3. Setup chat — `chatSetup(messages, course, existingPrefs)`

**Called from:** `POST /chat` (default mode, i.e. `mode !== 'reschedule'`).

**Goal:** hold a natural back-and-forth that collects three things before
declaring itself done: `availableDays`, `dailyHours`, and — if a specific
course is being set up — that course's `studyMode`.

The system prompt (`chatSetupSystemPrompt`) is rebuilt every call from two
independent signals: `course` (the specific course being set up, or `null`
when revisiting via Nav) and `existingPrefs` (whatever's already in
`preferences.json`, if anything). That gives Gemini the right opening move
in each case — greet and ask about availability for a first-time setup,
jump straight to "what would you like to change" when preferences already
exist (whether that's a revisit or a second course being added), and name
the specific course when one is being configured.

**Input:** the full message history (`{ role: 'user'|'model', content }[]`),
the course being configured (or `null`), and any existing preferences to
open with.

**Output contract:**
```json
{ "message": "string", "preferences": null }
```
or, once everything is collected:
```json
{
  "message": "string",
  "preferences": {
    "availableDays": ["Monday", "..."],
    "dailyHours": 2,
    "courseModes": { "<courseId>": "on-pace|ahead" }
  }
}
```
`validateChatResponse` enforces: `availableDays` is a non-empty array drawn
from real weekday names; `dailyHours` is a finite number in `(0, 24]`;
`courseModes` values are `"on-pace"` or `"ahead"`. `preferences` must stay
`null` until every required input is confirmed.

**Retry prompt:** re-sends the user's last message with an appended
reminder of the exact two allowed JSON shapes.

---

## 4. Reschedule chat — `chatReschedule(messages, preferences, scheduleSummary)`

**Called from:** `POST /chat` with `mode: "reschedule"`.

**Goal:** let the user describe what changed in plain language (missed a
few days, want different hours, switching a course to "ahead") and turn
that into one structured action.

**Input:** the message history, current `preferences.json`, and a
lightweight schedule summary (`buildScheduleSummary` — total task count,
date range, next 7 days' task counts) instead of the full schedule, to keep
the prompt small.

**Output contract:**
```json
{ "message": "string", "action": "none|reschedule|update_preferences", "preferenceUpdates": null, "rescheduleFromDate": null }
```
- `action: "reschedule"` requires a non-null `rescheduleFromDate` in
  `YYYY-MM-DD`.
- `action: "update_preferences"` requires `preferenceUpdates` to be a full
  merged preferences object — validated with the *same*
  `validateChatResponse` rules as setup mode.
- `action: "none"` while the bot is still gathering details.

The route layer (not the prompt) decides what "regenerate from today, never
into the past" means — see `docs/API.md` and the completion-preservation
note in `docs/DATABASE.md`.

**Retry prompt:** same shortened "return only raw JSON" pattern.
