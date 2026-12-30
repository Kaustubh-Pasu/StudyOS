# FRONTEND.md — StudyOS

Load this file when writing React components, pages, or anything inside
`frontend/`.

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
- Use tokens, never hardcoded colors. New UI reuses the existing components (`Icon`,
  `EmptyState`, `ProgressBar`, `TaskList`, `ChatThread` …) and classes (`.card`, `.btn-*`,
  `.notice`, `.badge`, `.toggle`, `.skeleton` …) before inventing new ones.

---

## The design

A semester is a climb under a night sky: the logo, the **Today** hero and its path all draw it.
Navy ink on cool paper carries everything, and one tangerine (`--accent`) marks what to do next.
Course colors only ever mean a course.

The typeface is Archivo, served with the app. Headings and numbers use its wide cut
(`font-stretch: var(--wide)`).

## Design tokens & theming

`index.css` opens with the tokens:
- `:root { … }` has the **light** palette and all scales.
- `:root[data-theme="dark"] { … }` has the **dark** palette, for the theme setting.
- `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { … } }`
  has the same dark values again, for the OS setting when no choice was made.
  **Keep these two dark blocks the same.**
- `@media (prefers-reduced-motion: reduce)`, at the end, turns motion off.

Token groups: neutrals (`--bg`, `--surface*`, `--border*`, `--text*`, `--selected`); the accent
(`--accent*`; text on it is always `--accent-fg`, and the accent used *as text* is
`--accent-text`); the hero's `--night*`, dark in both themes; `--success/warning/danger` with
`-tint` and `-fg`; `--course-1…8`; shadows, spacing (`--space-1…16`), radii, motion, `--ring` and
`--sidebar-w`.

**Course colors** come from `lib/courseColor.js`. A course gets the next of the eight colors in
the order the courses were added, so the first eight always differ. `useCourseStyle()` returns
`courseStyle(id)`, which sets `--course` on an element; its children use `var(--course)`. The
order was chosen so that neighbors stay apart for color-blind readers, and a color never stands
alone: the course's name is always beside it or in the label.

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

`App.jsx` renders an `.app-shell` grid: `<Sidebar>` and `<main class="app-main">`, with an
`.app-container` (at most 1160px) that holds exactly one screen. The sidebar is the same markup at
every size, and `index.css` changes its shape: a full column from 1040px, a rail of icons from
720px, and below that a bar at the bottom of the screen. Forms and chats use `.screen--narrow`.

---

## Component map

| Component | File | Role |
|---|---|---|
| `App` | `src/App.jsx` | Top-level view state machine (`VIEWS`), landing logic, renders `Sidebar` + the active screen. |
| `Sidebar` | `src/components/Sidebar.jsx` | The navigation: Today, Schedule, Courses, the course list, Add course, the setup link, Settings and the theme. The setup link reads "Finish setup" while courses exist without saved study hours, then "Revisit setup". A phone's bar leaves out the course list, setup link and theme, which are in Courses and Settings too. |
| `Dashboard` | `src/components/Dashboard.jsx` | The **Today** home: the hero (greeting, what is left, streak, next assessment, the day's ring and the semester path), the plan warning, today's topics, what is coming up, the next seven days and each course's progress. Offers to replan when earlier days have unfinished topics. Loads `GET /schedule/warnings` and ignores all but the latest request. With `needsSetup` and at least one course, shows a "Finish setting up" prompt. |
| `SemesterPath` | `src/components/SemesterPath.jsx` | The hero's drawing of the time the plan covers: a line that climbs from its first day to its last, today on it, and a mark for every assessment. |
| `ComingUp` / `WeekLoad` | `src/components/…` | The next assessments, and the planned hours of the next seven days as stacked bars, split by course. |
| `TaskList` | `src/components/TaskList.jsx` | The topics of one day, each with a button that finishes it or takes that back. Used by `Dashboard` and `ScheduleView`. |
| `PlanWarning` | `src/components/PlanWarning.jsx` | Banner for assessments whose work won't fit, with a **Reschedule** button when given `onReschedule`. Renders nothing when there is nothing to warn about. Text comes from `lib/warnings.js`. |
| `ProgressRing` / `ProgressBar` | `src/components/…` | The hero's ring, and the bar used everywhere else. |
| `ScheduleView` | `src/components/ScheduleView.jsx` | One day of the plan with the week above it, or the month (`CalendarView`). Shows the exams of a day, and opens `RescheduleModal`. |
| `CalendarView` | `src/components/CalendarView.jsx` | The month: the first topics of each day and every assessment, in their courses' colors. A phone shows marks instead of names, and the day's label for screen readers has them all. |
| `CoursesView` | `src/components/CoursesView.jsx` | A card for each course with its progress and next assessment, **Edit** (or **Finish review** for a course that was never reviewed) and delete. While the sample semester is loaded, offers to remove it. |
| `Settings` | `src/components/Settings.jsx` | Theme, study time, `AiProviderSettings`, `DataSettings` and the link to the licenses, in a narrow column. |
| `AiProviderSettings` | `src/components/AiProviderSettings.jsx` | Provider, server URL, API key and model. No provider is chosen on a first run. Shows only the fields the provider uses; **Load models** (`POST /settings/models`) also tests the connection. |
| `DataSettings` | `src/components/DataSettings.jsx` | The "Your data" section: what is stored and where (`GET /data`; a folder path, or an explanation of the volume in Docker), export, import and delete. Opens the two panels below, runs one action at a time and shows its result. Calls `onChanged` when stored data changed (also after a failed delete, which can be partial), `onDeleted` when all of it is gone, and `onSetup` for "Finish setup". |
| `ImportPanel` | `src/components/ImportPanel.jsx` | Choices for one checked file: add courses or replace everything. Starts on **Add**, or on **Replace** when no courses are stored. Not a `<form>`, so Enter on a radio or checkbox can't start an import. |
| `DeleteDataPanel` | `src/components/DeleteDataPanel.jsx` | Confirms deleting everything: the button works only after `delete` is typed. Names API keys set in the environment, which stay. |
| `CourseCreation` / `SetupChat` | `src/components/…` | The setup wizard, with `CourseEditor` as its review step (create → editor → chat). `WizardSteps` shows where in it the student is. `CourseCreation` also offers the sample semester while there are no courses. |
| `DocumentInput` | `src/components/DocumentInput.jsx` | Chooses a PDF, up to 8 photos or pasted text, also by dropping files on it. Converts photos one at a time. Used by `CourseCreation` and `AddFile`. |
| `PhotoList` / `PhotoPrivacy` / `PhotoNotice` | `src/components/…` | The chosen photos, which can be reordered and removed; who will receive them; and, after a read, what to check and which photos gave nothing. |
| `CourseEditor` | `src/components/CourseEditor.jsx` | Corrects a course: the review after an upload, and any later edit. Holds the draft, saves it with `PUT /courses/:id/outline`, asks before deleting finished topics or dates, and shows the result or the conflict. Reports unsaved changes through `onDirtyChange`. |
| `EditorDates` / `EditorModule` / `EditorControls` | `src/components/…` | The editor's dates list, one module with its topics, and the move and remove buttons they share. Setting a date on an undated assessment from the syllabus that covers several modules asks which ones it is for. |
| `AddFile` | `src/components/AddFile.jsx` | The editor's **Add files** panel: chooses one document and reads it with `POST /courses/:id/files/preview`. Stop, Cancel and leaving abort the read, and an answer that arrives later is ignored. |
| `FileSuggestions` | `src/components/FileSuggestions.jsx` | What the file would add, for the student to choose: modules, topics and dates. Topics and dates the file names differently from the course are always shown with what they were matched to, so a wrong match can be noticed. A day for an assessment of another type starts unticked. |
| `ConfirmPanel` | `src/components/ConfirmPanel.jsx` | A confirmation inside the page, used instead of browser dialogs. Focuses its heading when it appears. |
| `RescheduleModal` | `src/components/RescheduleModal.jsx` | Modal chat (`POST /chat`, `mode:"reschedule"`) with suggested replies and a summary of the change, followed by the `warnings` the response carries (via `PlanWarning`). Without a working AI provider it still offers `ReplanButton`. |
| `ReplanButton` | `src/components/ReplanButton.jsx` | Plans all unfinished work again from today, without AI (`POST /schedule/generate`). |
| `ChatThread` / `Suggestions` | `src/components/…` | The messages of both chats, and the replies to pick from. |
| `Icon` / `Logo` / `EmptyState` | `src/components/…` | The line icons, drawn in one file; the logo; and what a screen shows when it has nothing yet. |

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
  Docker sets `VITE_API_BASE` to the backend's published address.
- `calendar.js` — pure month-grid, cell-state and `assessmentsByDate` helpers (unit-tested).
- `useSchedule.js` — the `useSchedule()` hook: loads the plan, and finishes a topic or takes that
  back. A later load keeps the old plan on screen meanwhile.
- `images.js` — turns a photo into a JPEG that every provider can read (`toJpeg`). Goes by a
  file's contents, not its name. HEIC the browser can't open loads `heic-to`.
- `sampleData.js` — the sample semester, as an export file whose dates count from today.
- `outline.js` — **pure** functions for the editor's draft: every edit, what blocks saving,
  what will be removed, and the request body. Unit-tested.
- `suggestions.js` — **pure** functions for a file's suggestions: what is ticked, what has to
  be answered, `isNamedDifferently`, and adding the choices to the draft. Unit-tested.
- `documents.js` — **pure** helpers for one chosen document and its form fields. Unit-tested.
- `focus.js` — `mayMoveFocus(panel)`: after a long request, focus moves only if it is still in
  the panel or nowhere.
- `theme.js` — the `useTheme()` hook (above).
- `exportData.js` — `downloadExport()`, saves the export as `studyos-YYYY-MM-DD.json`.
- `format.js` — **pure** `pluralize`, `formatDate`, `formatBytes`, `formatMinutes`,
  `joinNames`, `describeFiles` and `isSameName`. Unit-tested.
- `dashboard.js` — **pure** dashboard helpers (`toDateStr`, `daysUntil`, `isRealDate`,
  `upcomingAssessments`, which leaves out assessments without a real date,
  `semesterSpan`, `dailyLoad`, `nextStudyDay`, `countOverdue`, `computeStreak`,
  `perCourseProgress`, `dayLabel`, `shortDate` …), unit-tested in
  `dashboard.test.js`; reused by `CoursesView` for per-course progress.
- `today.js` — `localToday()`, the browser's local date as `YYYY-MM-DD`. Every
  request that depends on the date sends it as `today` (see "Today's date" in
  `docs/API.md`); never compute it from the server.
- `warnings.js` — **pure** `warningLines(warnings)`: turns the API's
  `{ assessments, fix }` into the banner's lines and advice. Unit-tested.
- `courseColor.js` — one color for each course (see [tokens](#design-tokens--theming)).

---

## Styling conventions

- Token-driven, BEM-like class names (`.block`, `.block__part`, `.block--modifier`).
- Buttons: `.btn-primary` for the one thing to do on a screen (add `.btn-primary--danger` for an
  action that can't be undone), `.btn-secondary` for the rest, `.btn-delete` (quiet) and
  `.icon-button`. Switches between two or three views use `.toggle`.
- Reusable patterns: `.card`, `.notice` (something to know, with an optional button), `.badge`,
  `.progress-bar`, `.skeleton`, `.data-panel` (a panel opened inside a card), `.choice` (radio or
  checkbox with its text), `.dropzone`, `.sr-only`. Every control gets a `:focus-visible` ring
  (`var(--ring)`); icon-only buttons carry an `aria-label`.
- Nothing may scroll sideways from 320px up.
- Inline `style={{…}}` is only for one-off dynamic values (a computed width, a dot
  color) — not for static styling.
