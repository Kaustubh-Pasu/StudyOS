# FRONTEND.md — StudyOS

Load this file when writing React components, pages, or anything inside
`frontend/`. The full design system + layout rationale lives in
`docs/superpowers/specs/2026-07-06-frontend-redesign-design.md`.

---

## Rules

- No TypeScript. Plain JSX — match the surrounding style (function
  components, named helpers, no class components).
- No component library, no Tailwind, no CSS modules, no CSS-in-JS. Everything
  is one stylesheet: `frontend/src/index.css`. Theming is done with **CSS
  custom properties (design tokens)** declared at the top of that file — not a
  framework.
- Every backend call uses `API_BASE` imported from `frontend/src/lib/api.js`.
  Never hardcode an origin in a component.
- State lives in the component that owns the flow (`App.jsx` for view routing,
  each screen for its own form/chat state). There's no global store. The one
  shared cross-cutting concern is the theme, via the `useTheme()` hook.
- Use tokens, never hardcoded colors. New UI reuses the existing component
  classes (`.card`, `.btn-*`, `.empty-state`, `.progress-bar`, `.badge`,
  `.skeleton`, `.toggle`, `.stat-tile`, `.task-card` …) before inventing new ones.

---

## Design tokens & theming

`index.css` opens with four token contexts:
- `:root { … }` — the **light** palette + all scales.
- `:root[data-theme="dark"] { … }` — the **dark** palette (explicit toggle target).
- `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { … } }`
  — the same dark values, so the bare OS setting resolves to dark when the user
  hasn't chosen. **Keep these two dark blocks in sync.**
- `@media (prefers-reduced-motion: reduce)` — disables transitions/animations.

Token groups: neutral ramp (`--bg`, `--surface`, `--surface-2`, `--surface-hover`,
`--border`, `--border-strong`, `--text`, `--text-2`, `--text-3`); the indigo accent
(`--accent`, `--accent-hover/active/fg/tint/tint-2`, and **`--accent-text`** — a
contrast-safe token for the accent used *as text*, lighter in dark); semantic
`--success/warning/danger/info` (+ `-tint`/`-fg`); `--shadow-sm/md/lg`; spacing
(`--space-1…16`), radii (`--radius-sm…full`), motion (`--dur*`, `--ease*`), `--ring`,
and `--sidebar-w`.

`lib/theme.js` exposes `useTheme()` → `{ theme, setTheme, cycle }`:
- `theme` is `'system' | 'light' | 'dark'`, persisted to
  `localStorage('studyos-theme')`; it sets/removes `data-theme` on `<html>` and
  keeps the single `#theme-color` meta in sync. `window.matchMedia` is guarded so
  the hook is safe under jsdom (tests).
- A tiny pre-paint script in `index.html` applies the saved theme before first
  paint (no flash). The sidebar footer toggle (`cycle`) and the Settings
  "Appearance" control (`setTheme`) both drive the same state.

---

## App shell

`App.jsx` renders an `.app-shell` CSS grid: `<Sidebar>` + `<main class="app-main">`
containing an `.app-container` (max-width ~1000px) that holds exactly one screen.
Responsive: full 240px sidebar → **60px icon rail** (≤879px) → **off-canvas drawer**
with a hamburger (≤639px). Form/chat screens wrap in `.screen--narrow` (~640px).

---

## Component map

| Component | File | Role |
|---|---|---|
| `App` | `src/App.jsx` | Top-level view state machine (`VIEWS`), landing logic, renders `Sidebar` + the active screen. |
| `Sidebar` | `src/components/Sidebar.jsx` | Left nav: brand (drag region), Today/Schedule/Courses, the live course list, footer (setup link, Settings, theme toggle). The setup link reads "Finish setup" while courses exist without saved study hours, then "Revisit setup". Reloads the course list when the view or `dataVersion` changes. Responsive rail/drawer. |
| `Dashboard` | `src/components/Dashboard.jsx` | The **Today** home: greeting, the plan warning (below), stat tiles (progress ring, streak, courses, next assessment), today's plan, upcoming assessments + agenda, per-course progress. Loads `GET /schedule/warnings` and ignores all but the latest request. With `needsSetup` and at least one course, shows a "Finish setting up" prompt. |
| `PlanWarning` | `src/components/PlanWarning.jsx` | Banner for assessments whose work won't fit, with a **Reschedule** button when given `onReschedule`. Renders nothing when there is nothing to warn about. Text comes from `lib/warnings.js`. |
| `ProgressRing` | `src/components/ProgressRing.jsx` | Reusable SVG donut (value 0–100, `done` recolors to success). |
| `ScheduleView` | `src/components/ScheduleView.jsx` | Day list + Calendar toggle, task complete, opens `RescheduleModal`. |
| `CalendarView` | `src/components/CalendarView.jsx` | Month grid (via `lib/calendar.js`); today = solid accent, has-work = accent tint, done = success tint. |
| `CoursesView` | `src/components/CoursesView.jsx` | Course **card grid** with per-course progress (reuses `lib/dashboard`), **Edit** (or **Finish review** for a course that was never reviewed), delete, empty/skeleton states. |
| `Settings` | `src/components/Settings.jsx` | Appearance (theme) card, `AiProviderSettings` and `DataSettings`, in a narrow column. |
| `AiProviderSettings` | `src/components/AiProviderSettings.jsx` | Provider, server URL, API key and model. Shows only the fields the provider uses; **Load models** (`POST /settings/models`) also tests the connection. |
| `DataSettings` | `src/components/DataSettings.jsx` | The "Your data" section: what is stored and where (`GET /data`; a folder path, or an explanation of the volume in Docker), export, import and delete. Opens the two panels below, runs one action at a time and shows its result. Calls `onChanged` when stored data changed (also after a failed delete, which can be partial), `onDeleted` when all of it is gone, and `onSetup` for "Finish setup". |
| `ImportPanel` | `src/components/ImportPanel.jsx` | Choices for one checked file: add courses or replace everything. Starts on **Add**, or on **Replace** when no courses are stored. Not a `<form>`, so Enter on a radio or checkbox can't start an import. |
| `DeleteDataPanel` | `src/components/DeleteDataPanel.jsx` | Confirms deleting everything: the button works only after `delete` is typed. Names API keys set in the environment, which stay. |
| `CourseCreation` / `SetupChat` | `src/components/…` | The setup wizard, with `CourseEditor` as its review step (create → editor → chat), in `.screen--narrow`. |
| `DocumentInput` | `src/components/DocumentInput.jsx` | Chooses a PDF or pasted text. Used by `CourseCreation` and `AddFile`. |
| `CourseEditor` | `src/components/CourseEditor.jsx` | Corrects a course: the review after an upload, and any later edit. Holds the draft, saves it with `PUT /courses/:id/outline`, asks before deleting finished topics or dates, and shows the result or the conflict. Reports unsaved changes through `onDirtyChange`. |
| `EditorDates` / `EditorModule` / `EditorControls` | `src/components/…` | The editor's dates list, one module with its topics, and the move and remove buttons they share. Setting a date on an undated assessment from the syllabus that covers several modules asks which ones it is for. |
| `AddFile` | `src/components/AddFile.jsx` | The editor's **Add files** panel: chooses one document and reads it with `POST /courses/:id/files/preview`. Stop, Cancel and leaving abort the read, and an answer that arrives later is ignored. |
| `FileSuggestions` | `src/components/FileSuggestions.jsx` | What the file would add, for the student to choose: modules, topics and dates. Topics and dates the file names differently from the course are always shown with what they were matched to, so a wrong match can be noticed. A day for an assessment of another type starts unticked. |
| `ConfirmPanel` | `src/components/ConfirmPanel.jsx` | A confirmation inside the page, used instead of browser dialogs. Focuses its heading when it appears. |
| `RescheduleModal` | `src/components/RescheduleModal.jsx` | Modal chat (`POST /chat`, `mode:"reschedule"`) with a diff summary, followed by the `warnings` the response carries (via `PlanWarning`). |

`Nav.jsx` was removed — the sidebar replaces it.

---

## View-state flow (`App.jsx`)

`App` holds one `view` (a `VIEWS` enum:
`DASHBOARD | CREATE | REVIEW | CHAT | SCHEDULE | COURSES | SETTINGS`)
and renders one screen. On first load it lands on **DASHBOARD** if a schedule
exists, else **COURSES** if any course exists, else **CREATE** (first run) — decided
by an AbortController-guarded mount effect (`view` is `null` briefly, showing a
skeleton). The sidebar navigates via `onNavigate(view)`.

The wizard path is linear: `CourseCreation` → `CourseEditor` → `SetupChat` → generate →
`DASHBOARD`. After an upload the editor names the modules that came without topics.
`REVIEW` shows the editor. Courses opens it too; after a later edit it stays open.

Every change of screen the student starts goes through `leave()`, which asks first when the
editor has unsaved changes. `beforeunload` covers closing or reloading the tab. Leaving the
editor clears `courseData`, so a later setup chat isn't tied to that course. A request that
finishes after the student went to another screen doesn't pull them back.

While a file is read and while its suggestions are open, the editor is locked and counts as
having unsaved changes, because the suggestions refer to the draft that was sent. Save also
waits while the panel holds a file or text that hasn't been read.

`refresh()` re-checks `GET /preferences` + `GET /settings` on mount, after course
deletions and after an import or delete in Settings, to gate the setup
link, the setup prompt and the "Choose an AI provider" banner (`ready` is false).

---

## `lib/`

- `api.js` — exports `API_BASE` (`import.meta.env.VITE_API_BASE ?? 'http://localhost:3001'`).
  Also `requestJSON` and `sendJSON`, which call the backend and throw its error message.
  The error's `status` is the HTTP status. An answer that breaks off counts as unreachable.
  The desktop build leaves `VITE_API_BASE` empty, so calls are same-origin; Docker
  sets it to the backend's published address.
- `calendar.js` — pure month-grid + cell-state helpers for `CalendarView` (unit-tested).
- `outline.js` — **pure** functions for the editor's draft: every edit, what blocks saving,
  what will be removed, and the request body. Unit-tested.
- `suggestions.js` — **pure** functions for a file's suggestions: what is ticked, what has to
  be answered, `isNamedDifferently`, and adding the choices to the draft. Unit-tested.
- `documents.js` — **pure** helpers for one chosen document and its form fields. Unit-tested.
- `focus.js` — `mayMoveFocus(panel)`: after a long request, focus moves only if it is still in
  the panel or nowhere.
- `theme.js` — the `useTheme()` hook (above).
- `exportData.js` — `downloadExport()`, saves the export as `studyos-YYYY-MM-DD.json`.
- `format.js` — **pure** `pluralize`, `formatDate`, `formatBytes` and `isSameName`. Unit-tested.
- `dashboard.js` — **pure** dashboard helpers (`toDateStr`, `daysUntil`, `isRealDate`,
  `upcomingAssessments`, which leaves out assessments without a real date,
  `computeStreak`, `perCourseProgress`, `dayLabel`, `shortDate`), unit-tested in
  `dashboard.test.js`; reused by `CoursesView` for per-course progress.
- `today.js` — `localToday()`, the browser's local date as `YYYY-MM-DD`. Every
  request that depends on the date sends it as `today` (see "Today's date" in
  `docs/API.md`); never compute it from the server.
- `warnings.js` — **pure** `warningLines(warnings)`: turns the API's
  `{ assessments, fix }` into the banner's lines and advice. Unit-tested.
- `courseColor.js` — `courseDotColor(id)`, the shared course-dot color used by both
  `Sidebar` and `CoursesView` so a course keeps one color everywhere.

---

## Styling conventions

- Token-driven, BEM-ish class names (`.block`, `.block--modifier`, second class for
  the modifier). Cards: `--surface` + `1px --border` + `--radius-lg` + `--shadow-sm`.
- Buttons: `.btn-primary` (solid accent; add `.btn-primary--danger` for an action that
  can't be undone), `.btn-secondary` (bordered surface),
  `.btn-ghost`/`.btn-delete` (quiet). Two-way switches use the segmented `.toggle`.
- Reusable patterns: `.stat-tile`, `.progress-ring`/`.progress-bar`, `.task-card`,
  `.badge` (tint bg + `-fg`/`--accent-text`), `.empty-state`, `.skeleton`,
  `.nav-item`, `.course-card`, `.data-panel` (a panel opened inside a card), `.choice`
  (radio or checkbox with its text), `.sr-only` (for screen readers only). Every interactive element gets a `:focus-visible`
  ring (`var(--ring)`); icon-only buttons carry `aria-label`s.
- Inline `style={{…}}` is only for one-off dynamic values (a computed width, a dot
  color) — not for static styling.
