# FRONTEND.md — StudyOS

Load this file when writing React components, pages, or anything inside
`frontend/`.

---

## Rules

- No TypeScript. Plain JSX — match the surrounding style exactly (function
  components, no class components, no default-export wrapping).
- No component library, no Tailwind, no CSS modules. Everything is one
  file: `frontend/src/index.css`, using plain class names and the existing
  visual language (see "Styling" below).
- Every backend call uses `API_BASE` imported from `frontend/src/lib/api.js`.
  Never hardcode `http://localhost:3001` (or any other origin) in a
  component.
- State lives in the component that owns the flow (`App.jsx` for view
  routing, each screen component for its own form/chat state) — there's no
  global store, no Context, no Redux.

---

## Component map

| Component | File | Role |
|---|---|---|
| `App` | `src/App.jsx` | Owns the top-level view state machine (see below) and renders `Nav` + the active screen. |
| `Nav` | `src/components/Nav.jsx` | Sticky top bar. "My Schedule" (when a schedule exists), "Courses" (always), "Revisit Setup" (once setup has completed). |
| `CourseCreation` | `src/components/CourseCreation.jsx` | "Add a course" screen — course name + PDF upload or pasted text, posts to `POST /upload`. |
| `SupplementUpload` | `src/components/SupplementUpload.jsx` | Shown when `POST /upload` returns flagged (zero-concept) modules; uploads supplemental material to `POST /upload/supplement`, loops until nothing's flagged. |
| `ConceptReview` | `src/components/ConceptReview.jsx` | Rename / reorder / remove parsed concepts, then `PATCH /upload/confirm/:courseId`. |
| `SetupChat` | `src/components/SetupChat.jsx` | The setup conversation (`POST /chat`, default mode). Shows a preferences summary + "Generate Schedule" button once Gemini returns non-null `preferences`. |
| `ScheduleView` | `src/components/ScheduleView.jsx` | The main schedule screen — Day/Calendar toggle, task list, mark-complete, opens `RescheduleModal`; its empty state (no schedule yet) also offers an "Add a course" entry point. |
| `CalendarView` | `src/components/CalendarView.jsx` | Month grid rendering of `schedule.json` (via `lib/calendar.js`); clicking a day hands the date back to `ScheduleView`. |
| `RescheduleModal` | `src/components/RescheduleModal.jsx` | Modal chat (`POST /chat`, `mode: "reschedule"`); shows a diff summary once the schedule is regenerated. |
| `CoursesView` | `src/components/CoursesView.jsx` | Course-management screen — lists every course (`GET /courses`) with counts, deletes with confirm (`DELETE /courses/:id`), and a prominent "Add a course" entry point. |

---

## View-state flow (`App.jsx`)

`App` holds one `view` state variable, a `VIEWS` enum
(`CREATE | SUPPLEMENT | REVIEW | CHAT | SCHEDULE | COURSES`), and renders
exactly one screen component at a time based on it — there's no router.

The main path is linear: `CourseCreation` → (if any module parsed with zero
concepts) `SupplementUpload` → `ConceptReview` → `SetupChat` →
`ScheduleView`. `SupplementUpload` is skipped entirely when nothing was
flagged. `Nav`'s "Revisit Setup" (once setup has completed) jumps directly
back into `SetupChat` with `revisiting = true`. `Nav`'s "Courses" link is
always available and routes to `CoursesView` regardless of setup state.
There are two "Add a course" entry points — `CoursesView`'s header button
and `ScheduleView`'s empty state (shown before any schedule exists) — and
both route back to `CREATE`. Adding a
second course re-enters the same create → review → setup → generate flow;
generating again regenerates the combined schedule across every course
(completion-preserving — see `docs/DATABASE.md`).

Supporting state: `courseData` (the in-flight course object passed between
`CourseCreation`/`SupplementUpload`/`ConceptReview`/`SetupChat` — `null`
when `SetupChat` is opened via "Revisit Setup" instead of after a fresh
upload), `setupDone`/`scheduleReady` (booleans checked on mount via
`GET /preferences` and `GET /schedule`, and set directly by the handlers
below — gate what `Nav` shows), and `revisiting` (tells `SetupChat` whether
it's a fresh setup or a revisit, which changes its seed message).

Key handlers: `handleUploadSuccess`/`handleSupplementSuccess` route to
`SUPPLEMENT` or `REVIEW` depending on `flaggedModules`; `handleConfirm`
moves to `CHAT`; `handleSetupComplete` marks `setupDone`/`scheduleReady`,
clears `courseData`, and moves to `SCHEDULE`; `handleRevisit` sets
`revisiting = true` and moves to `CHAT` with no `courseData`; deleting a
course from `CoursesView` re-checks `setupDone`/`scheduleReady` since
removing the last course can invalidate both.

---

## `lib/api.js`

Exports a single constant:
```js
export const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:3001';
```
Every component builds requests as `` fetch(`${API_BASE}/upload`, …) ``,
etc. There's no typed wrapper/client object — just this one shared base
URL, kept in one place so it's the only thing that changes between local
dev, Docker, and any future deployment.

---

## `lib/calendar.js`

Pure helper functions consumed by `CalendarView` (unit-tested in
`lib/calendar.test.js`):
- `buildCalendarCells(year, month)` — 7-column grid for a month, `null` for
  leading/trailing padding cells.
- `getCellState(dateStr, schedule, today)` — derives `{ hasWork, allDone,
  isToday, taskCount }` for one cell from the schedule data.
- `isCellSelectable(state)` — a cell is clickable if it has scheduled work,
  or if it's today (today always routes to the Day view, even with nothing
  scheduled, so the empty-day state is reachable from the calendar).
- `formatDisplayDate(dateStr)` — short human-readable date for
  `aria-label`s.

---

## Styling

Everything styles off `frontend/src/index.css` — one global stylesheet, no
scoping. Conventions to match:
- Flat, component-ish class names (`.task-card`, `.chat-bubble`,
  `.calendar-cell`), with BEM-ish modifiers via a second class
  (`.task-card--done`, `.chat-bubble--user`).
- Cards: white background, `1px solid #e4e4e4`, border-radius 9–10px.
- Buttons: `.btn-primary` (solid black) for the primary action per screen,
  plain bordered buttons otherwise; `.toggle` for two-way switches
  (PDF/paste, Day/Calendar).
- Inline `style={{ ... }}` is used sparingly for one-off spacing tweaks
  (e.g. a top margin on a conditionally-rendered element) rather than
  adding a new class for something used once — follow that judgment call,
  don't invent a CSS-in-JS pattern.
- Color is mostly grayscale (`#111` / `#555` / `#777` / `#e4e4e4`) with a
  few semantic accents: green (`#2a7` / `#16a34a`) for done/success, red
  (`#c00`) for errors, blue (`#3b5bdb`) for the calendar's task-count badge.
