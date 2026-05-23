# Feature 3: Setup Conversation & Preference Storage — Design

**Date:** 2026-05-23  
**Status:** Approved

---

## Goal

After a user confirms their parsed concept list, a chatbot collects three pieces of information — available study days, daily study hours, and per-course study mode (On Pace / Ahead) — then writes those preferences to `data/preferences.json`. A minimal nav bar exposes a "Revisit Setup" entry point so the user can update preferences at any time.

---

## Architecture

Three new backend routes, one new Gemini service function, two new frontend components, and updates to `App.jsx`.

| Layer | File | What's added |
|---|---|---|
| Backend | `backend/src/routes/chat.js` | `POST /chat`, `GET /preferences`, `POST /schedule/generate` (stub) |
| Backend | `backend/src/services/gemini.js` | `chatSetup(messages, course, existingPrefs)` |
| Backend | `backend/src/index.js` | Mount `/chat` router |
| Frontend | `frontend/src/components/SetupChat.jsx` | Chatbot UI |
| Frontend | `frontend/src/components/Nav.jsx` | Minimal persistent header |
| Frontend | `frontend/src/App.jsx` | `chat` view, `setupDone` state, nav integration |

**App flow:** `create → (supplement?) → review → chat → [schedule, Feature 4]`

---

## Backend

### POST /chat

**Request body:**
```json
{
  "messages": [{ "role": "user | model", "content": "string" }],
  "course": { "id": "string", "name": "string" }
}
```

**Behavior:**
1. Read `data/preferences.json` from disk if it exists — pass as `existingPrefs` to `chatSetup()`.
2. Call `chatSetup(messages, course, existingPrefs)` in `gemini.js`.
3. If the response contains non-null `preferences`, write to `data/preferences.json` before responding.
4. Return `{ message: string, preferences: object | null }`.

**Response (mid-conversation):**
```json
{ "message": "Which days of the week are you available to study?", "preferences": null }
```

**Response (on completion):**
```json
{
  "message": "You're all set! Here's your study plan summary...",
  "preferences": {
    "availableDays": ["Monday", "Wednesday", "Friday"],
    "dailyHours": 2,
    "courseModes": { "cs2114-mpgbs6nv": "ahead" }
  }
}
```

### GET /preferences

Returns `data/preferences.json` as JSON, or 404 if it doesn't exist yet. Used by the frontend on app load (to set `setupDone`) and on revisit (to prime the chat context).

### POST /schedule/generate

Stub. Returns HTTP 501 `{ "error": "Not implemented" }`. Establishes the integration point for Feature 4.

### preferences.json schema

```json
{
  "availableDays": ["Monday", "Wednesday", "Friday"],
  "dailyHours": 2,
  "courseModes": {
    "<courseId>": "on-pace | ahead"
  }
}
```

`courseModes` accumulates across multiple course uploads — each course's mode is keyed by its `courseId`.

---

## Gemini service: chatSetup

```
chatSetup(messages, course, existingPrefs) → { message, preferences }
```

**System prompt instructs the bot to:**
- Collect `availableDays` (which days of the week), `dailyHours` (how many hours per day), and study mode for the specific course (`on-pace` or `ahead`).
- When `existingPrefs` is provided, open with a summary of current settings and ask what the user wants to change.
- Return **only valid JSON** matching `{ "message": string, "preferences": null | { availableDays, dailyHours, courseModes } }` — no markdown, no freeform text outside the JSON object.
- Keep `preferences: null` until all three inputs are confirmed. Once confirmed, populate `preferences` in the response.

**Implementation:**
- Uses `model.startChat({ history: allButLastMessage })` then `chat.sendMessage(lastUserMessage)`.
- `extractJSON` + retry pattern (identical to `parseSyllabus`) to handle any malformed responses.

---

## Frontend

### Nav.jsx

A thin persistent `<nav>` rendered at the top of `.app`. Contains:
- App name ("StudyOS") on the left.
- "Revisit Setup" link on the right, rendered only when `setupDone === true`.

Clicking "Revisit Setup" calls an `onRevisit` prop handler (defined in `App.jsx`), which transitions `view` to `'chat'` with `revisiting: true`.

### SetupChat.jsx

**Props:** `courseData`, `revisiting`, `onComplete`

**State:** `messages` (array of `{ role, content }`), `input` (string), `loading` (bool), `error` (string | null), `preferences` (object | null)

**On mount (revisiting mode):**
- Call `GET /preferences` to load existing prefs.
- Seed `messages` with an invisible system-level user message so the bot opens by summarizing current settings. (The seeded message is included in the history sent to `/chat` but not rendered in the UI.)

**Send flow:**
1. Guard: do nothing if `input` is empty.
2. Append `{ role: 'user', content: input }` to `messages`.
3. Clear `input`, set `loading: true`.
4. POST `{ messages, course: { id: courseData.courseId, name: courseData.name } }` to `/chat`.
5. Append `{ role: 'model', content: response.message }` to `messages`.
6. If `response.preferences` is non-null, set `preferences` state.

**Completion UI:** When `preferences` is non-null, render a summary card below the thread:
- Available days, daily hours, study mode for this course.
- A "Generate Schedule" button that POSTs to `/schedule/generate` (stub 501), shows a "coming soon" inline message, then calls `onComplete` to transition back to the course creation screen.

### App.jsx changes

- Add `setupDone` state, initialized by calling `GET /preferences` on mount (`true` if 200, `false` if 404).
- `handleConfirm` (called after concept review) now transitions `view` to `'chat'` instead of resetting to `'create'`.
- Add `revisiting` state (bool).
- Add `'chat'` branch: `<SetupChat courseData={courseData} revisiting={revisiting} onComplete={handleSetupComplete} />`.
- `handleSetupComplete` sets `setupDone = true`, resets to `view = 'create'`.
- Add `onRevisit` handler: sets `revisiting = true`, `view = 'chat'`.
- Pass `setupDone` and `onRevisit` to `<Nav>`.

---

## Error handling

| Scenario | Handling |
|---|---|
| Gemini returns malformed JSON | `extractJSON` + one retry (same as `parseSyllabus`) |
| `preferences.json` write fails | Return HTTP 500 with error message |
| `GET /preferences` file not found | Return HTTP 404 |
| User sends empty message | Client-side guard — do not POST |
| `/chat` network error | Show inline `.error` paragraph in SetupChat |

---

## Tests

**File:** `backend/src/__tests__/chat.test.js` (Jest + Supertest, mocking `gemini.js`)

| Test | Assertion |
|---|---|
| `POST /chat` mid-conversation | Returns `{ message, preferences: null }` |
| `POST /chat` on completion | Returns `{ message, preferences: {...} }`, writes `preferences.json` |
| `POST /chat` missing body fields | Returns 400 |
| `GET /preferences` — no file | Returns 404 |
| `GET /preferences` — file exists | Returns 200 with preferences object |
| `POST /schedule/generate` | Returns 501 |

No frontend tests — consistent with existing project test scope.
