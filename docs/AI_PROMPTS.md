# AI_PROMPTS.md — StudyOS

Load this file when working on syllabus parsing, the setup chat, or the
rescheduler.

---

## Rules

- Prompts and validation live in `backend/src/services/ai.js`. They must work
  with every provider, so don't add provider-specific wording or options there.
- `ai.js` sends `{ system, messages }` to `generateText()` in
  `services/providers`, which uses the provider chosen in Settings. Differences
  between providers belong in their adapter.
- Every prompt instructs the model to return **only** raw JSON — no markdown
  fences, no prose. Responses are still defensively parsed (see "Extracting
  JSON" below) because models don't always comply.
- Every entry point (`parseSyllabus`, `parseModuleSupplement`, `chatSetup`,
  `chatReschedule`) validates the parsed JSON against a hand-written shape
  check. If parsing or validation fails, it retries **once** with a
  shorter, stricter prompt. If the retry also fails, the user is told to try
  again or choose a more capable model (`502`). Provider errors, such as a
  rejected key, are not retried.

---

## Extracting JSON from a response

`extractJSON()` tries, in order: parse the trimmed text as-is; drop any
reasoning that ends in `</think>`; strip
` ```json ` / ` ``` ` fences and parse; regex out the outermost `{...}`
object and parse. It throws if none of those succeed. Every AI call
routes its response through this before validating.

---

## 1. Syllabus parsing — `parseSyllabus(syllabusText)`

**Called from:** `POST /upload`.

**Input:** raw syllabus text (pasted, or extracted from a PDF via
`pdf-parse`).

**Output contract** (`SCHEMA` in `ai.js`):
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

**Prompt rules given to the model:**
- `difficulty` must be an integer 1–5.
- Dates must be `YYYY-MM-DD` or `null` if not found.
- Include every module and concept it can identify.
- `assessmentDates` may be an empty array.

`validateSyllabus()` then checks every module has a `name` and a `concepts` array,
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
the prompt instructs the model to return *only* the named target modules (by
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
the saved preferences, if anything). That gives the model the right opening move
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

"Ahead" is described to the model as aiming to finish each module a week before
its assessment, which is what the scheduler does (7 days early). The syllabus
holds assessment dates, not class dates, so StudyOS can't know when class covers
a module. Ahead moves that course's work earlier relative to other courses; with
one course the plan doesn't change.

**Retry prompt:** re-sends the user's last message with an appended
reminder of the exact two allowed JSON shapes.

---

## 4. Reschedule chat — `chatReschedule(messages, preferences, scheduleSummary)`

**Called from:** `POST /chat` with `mode: "reschedule"`.

**Goal:** let the user describe what changed in plain language (missed a
few days, want different hours, switching a course to "ahead") and turn
that into one structured action.

**Input:** the message history, the saved preferences, and a
lightweight schedule summary (`buildScheduleSummary` — total task count
including finished tasks, date range, task counts for the next 7 planned days
from the student's `today`) instead of the full schedule, to keep the prompt
small.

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

The route layer (not the prompt) decides what a reschedule does: it rebuilds the
plan from the student's `today`, never into the past, and never touches finished
work — see `docs/API.md` and `docs/DATABASE.md`. The model must still give a
`rescheduleFromDate` for a `reschedule` action, but the planner doesn't use it:
every unfinished concept is planned again from today, so missed days move
forward. The response also carries the rebuild's `diff` and plan `warnings`.

**Retry prompt:** same shortened "return only raw JSON" pattern.
