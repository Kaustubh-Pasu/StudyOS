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
  each screen for its own form/chat state). There's no global store. Shared across screens
  are only the theme (`useTheme()`), the course colors (`useCourseStyle()`) and the focus timer
  (`useFocus()`).
- Screens that show the same data find out about changes through events on `window`:
  `announcePlanChange()` for the plan, `announceTodosChange()` for to-dos, and `SESSION_SAVED`
  (`lib/focusTimer.jsx`) after study time was saved.
- Text from the AI or the student is rendered as text. Never use `dangerouslySetInnerHTML`.
- Use tokens, never hardcoded colors. New UI reuses the existing components (`Icon`,
  `EmptyState`, `ProgressBar`, `TaskList`, `ChatThread` …) and classes (`.card`, `.btn-*`,
  `.notice`, `.badge`, `.toggle`, `.skeleton` …) before inventing new ones.

---

## The design

Quiet and native, like an app that came with the computer. The page is light gray, content sits
on white groups without borders, and rows inside a group are divided by a hairline that starts at
the text. One blue (`--accent`) marks what can be acted on and what is done. Course colors only
ever mean a course: a dot, a check circle or a bar, never a whole background or text.

The typeface is the system's own (San Francisco on Apple devices), so no font is downloaded.
Weights are 400, 500, 600 and 700. Actions are pills: blue for the main one, gray for the others.
The logo is an open book with a dot above it, someone reading; `public/favicon.svg` has the same
drawing, and the PNG icons are rendered from it.

## Design tokens & theming

`index.css` opens with the tokens:
- `:root { … }` has the **light** palette and all scales.
- `:root[data-theme="dark"] { … }` has the **dark** palette, for the theme setting.
- `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { … } }`
  has the same dark values again, for the OS setting when no choice was made.
  **Keep these two dark blocks the same.**
- `@media (prefers-reduced-motion: reduce)`, at the end, turns motion off.

Token groups: neutrals (`--bg`, `--surface*`, `--sidebar`, `--border*`, `--text*`, `--selected`,
`--scrim`); the accent (`--accent*`; text on it is always `--accent-fg`, and the accent used *as
text* is `--accent-text`); `--success/warning/danger` with `-tint` and `-fg`; `--course-1…8`;
shadows (only for what floats), spacing (`--space-1…16`), radii, motion, `--ring` and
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

`FocusBar` and `CommandPalette` are rendered once beside `<main>`, so they are there on every
screen. `FocusProvider` wraps the whole shell. `main.jsx` starts the reminders and, in a
production build, registers the service worker.

---

## Component map

| Component | File | Role |
|---|---|---|
| `App` | `src/App.jsx` | Top-level view state machine (`VIEWS`), landing logic, renders `Sidebar` + the active screen. |
| `Sidebar` | `src/components/Sidebar.jsx` | Search, and the navigation: Today, Schedule, Recall, Courses, Progress, the course list, Add course, the setup link, Settings and the theme. The setup link reads "Finish setup" while courses exist without saved study hours, then "Revisit setup". A phone's bar leaves out the course list, setup link and theme, which are in Courses and Settings too. |
| `Dashboard` | `src/components/Dashboard.jsx` | The **Today** home: the hero (greeting, what is left, streak, next assessment, the day's ring and the semester path), the plan warning, today's topics, `TodayTodos`, `RecallPrompt`, what is coming up, the next seven days and each course's progress. Offers to replan when earlier days have unfinished topics. Loads `GET /schedule/warnings` and ignores all but the latest request. The streak comes from `GET /insights`. With `needsSetup` and at least one course, shows a "Finish setting up" prompt. |
| `SemesterPath` | `src/components/SemesterPath.jsx` | The time the plan covers as a line from its first day to its last, today on it, and a mark for every assessment. |
| `ComingUp` / `WeekLoad` | `src/components/…` | The next assessments, and the planned hours of the next seven days as stacked bars, split by course. |
| `TaskList` | `src/components/TaskList.jsx` | The topics of one day, each with a button that finishes it or takes that back. Its name opens the topic page, and an unfinished one can be moved to the next day or started with a timer. Used by `Dashboard` and `ScheduleView`. |
| `TopicView` | `src/components/TopicView.jsx` | One topic: its place in the plan, time studied against the plan, finish or reopen, the timer, and the topics before and after it. Loads `GET /topics/:id`, and again when the plan changes or study time was saved. |
| `TopicNotes` / `TopicGuide` / `TopicCards` | `src/components/…` | The parts of the topic page. The notes save themselves (`useNotes`) and are saved before the AI reads them. The guide hides the answers to its questions until asked. `TopicCards` offers suggested cards to pick from and holds `CardEditor`. Without AI, the guide says how to turn it on and nothing is suggested. |
| `CardEditor` | `src/components/CardEditor.jsx` | Lists, adds, edits and deletes a topic's own cards. |
| `RecallView` / `RecallCard` | `src/components/…` | A session of up to 20 due cards, one at a time: think or type an answer, reveal, rate. A card rated Again comes back at the end of the session. The session follows the rating the server confirms, including after a retry. **Check my answer** is offered for a typed answer to a topic's own card when AI is ready. |
| `RecallPrompt` | `src/components/RecallPrompt.jsx` | On Today: how many cards are due. Renders nothing when none are. |
| `FocusBar` / `FocusMode` / `FocusRing` | `src/components/…` | The running timer as a bar over every screen, and as a full-screen dialog with a large ring. The bar also shows time that couldn't be saved, with another try. |
| `TodayTodos` | `src/components/TodayTodos.jsx` | To-dos on Today: overdue, today, undated, the next three days, and those done lately. Finishing and deleting can be undone. Undo of a delete restores the same to-do, including its original completion day. |
| `TodoList` / `TodoItem` / `TodoQuickAdd` | `src/components/…` | A list of to-dos, one that is edited in place, and the line that shows live what it understood. `ScheduleView` uses the first two. |
| `CommandPalette` | `src/components/CommandPalette.jsx` | Search for a screen, topic or action, or add the text as a to-do. Also owns the app-wide keyboard shortcuts, and the round search button on a phone. |
| `PaletteList` / `PaletteHelp` | `src/components/…` | Its results, and the list of shortcuts. |
| `ProgressView` | `src/components/ProgressView.jsx` | The Progress screen: switches between `InsightsPanel` and `GradesPanel`. |
| `InsightsPanel` | `src/components/InsightsPanel.jsx` | `GET /insights`: this week, the streak, time by course and pace. Its other parts are `InsightActivity` (26 weeks of days, with a table for screen readers) and `InsightRecall.jsx` (how much is remembered, the next seven days, topics missed most). |
| `GradesPanel` / `GradeCard` | `src/components/…` | A card for each course: target, graded items and one sentence about what is needed. **What if** works on a copy that is never saved. |
| `PlanWarning` | `src/components/PlanWarning.jsx` | Banner for assessments whose work won't fit, with a **Reschedule** button when given `onReschedule`. Renders nothing when there is nothing to warn about. Text comes from `lib/warnings.js`. |
| `ProgressRing` / `ProgressBar` | `src/components/…` | The hero's ring, and the bar used everywhere else. |
| `ScheduleView` | `src/components/ScheduleView.jsx` | One day of the plan with the week above it, or the month (`CalendarView`). Shows the exams and to-dos of a day, and opens `RescheduleModal`. |
| `CalendarView` | `src/components/CalendarView.jsx` | The month: the first topics of each day, every assessment, in their courses' colors, and to-dos. A phone shows marks instead of names, and the day's label for screen readers has them all. |
| `CoursesView` | `src/components/CoursesView.jsx` | A card for each course with its progress and next assessment, **Edit** (or **Finish review** for a course that was never reviewed) and delete. While the sample semester is loaded, offers to remove it. |
| `Settings` | `src/components/Settings.jsx` | Theme, study time, `ReminderSettings`, `CalendarSettings`, `AiProviderSettings`, `DataSettings` and the link to the licenses, in a narrow column. |
| `ReminderSettings` | `src/components/ReminderSettings.jsx` | The two reminders and their times. Asks for permission when one is turned on, and can send a test. |
| `CalendarSettings` | `src/components/CalendarSettings.jsx` | What the calendar feed includes, its address to copy, and the file to download. The choice is only in the address and isn't stored. |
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
`DASHBOARD | CREATE | REVIEW | CHAT | SCHEDULE | COURSES | RECALL | PROGRESS | TOPIC | SETTINGS`)
and renders one screen. `visit` holds the view; a visit to `TOPIC` also has the `topicId` and the
screen its back button returns to. On first load it lands on **DASHBOARD** if a schedule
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
link, the setup prompt and the "Choose an AI provider" banner. The banner only shows while `ready` is false
and only on `CREATE`, `REVIEW` and `CHAT`, the screens that need AI.

---

## `lib/`

- `api.js` — exports `API_BASE` (`import.meta.env.VITE_API_BASE ?? 'http://localhost:3001'`).
  Also `requestJSON` and `sendJSON`, which call the backend and throw its error message.
  The error's `status` is the HTTP status. An answer that breaks off counts as unreachable.
  Docker sets `VITE_API_BASE` to the backend's published address.
- `calendar.js` — pure month-grid, cell-state, `assessmentsByDate` and `todosByDate` helpers
  (unit-tested).
- `useSchedule.js` — the `useSchedule()` hook: loads the plan, finishes a topic or takes that
  back, and moves one to another day. A later load keeps the old plan on screen meanwhile. Also
  `announcePlanChange()`.
- `useTodos.js` — the `useTodos()` hook, `addTodo` and `announceTodosChange()`.
- `quickAdd.js` — **pure** `parseQuickAdd(text, { today, courses })`: the day, time and course in a
  line such as "essay fri 5pm #bio". Unit-tested.
- `focusTimer.jsx` — `FocusProvider` and `useFocus()`: start, pause, resume, finish or discard the
  one timer there can be, and save its time with `POST /sessions`.
- `focusClock.js` — **pure** rules of the timer. It stores when things started and not how long
  they lasted, so a sleeping tab, a reload and a second tab read the same time. Unit-tested.
- `focusStorage.js` / `chime.js` — the timer in `localStorage`, shared by all tabs, and the sound,
  made with Web Audio.
- `topic.js` — `useNotes()`, `useAiReady()` and the wording of the topic page. Notes are saved after
  0.8 seconds without typing, on blur, when the tab is hidden and when the topic is left. Until
  then a draft is in `localStorage`. Reopening a topic waits for any earlier save and uses the
  confirmed text and revision to decide what still needs saving. If another tab changed the
  notes, both texts are kept, one below the other. An incomplete conflict response leaves the
  draft in place and shows a save error.
- `recall.js` — `useRecallQueue()` and the steps of a recall session. The intervals come from the
  server.
- `commands.js` — **pure** ranking of what the palette finds, the list of screens and shortcuts,
  and `openPalette()`. Unit-tested.
- `insights.js` — **pure** wording and levels for `InsightsPanel`. Unit-tested.
- `grades.js` — **pure** grade drafts, and the same `standing` as in the backend's
  `services/gradeMath.js`, for scores that aren't saved. Keep the two the same. Unit-tested.
- `gradeDrafts.js` — keeps incomplete or failed grade drafts in memory when leaving Progress.
  Only the latest save for a course can clear its draft. Replacing or deleting everything
  clears all grade drafts and ignores replies to earlier saves.
- `reminders.js` — `startReminders()` checks every minute whether a reminder is due, asks the
  backend what is left, and sends each at most once a day, whichever tab does it.
- `images.js` — turns a photo into a JPEG that every provider can read (`toJpeg`). Goes by a
  file's contents, not its name. HEIC the browser can't open loads `heic-to`.
- `sampleData.js` — the sample semester, as an export file whose dates count from today. Loading
  and removing it keeps to-dos and study time the student already had. `sampleContent.js` holds
  its notes, guides, cards, to-dos and grades.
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
  `formatTime`, `joinNames`, `describeFiles` and `isSameName`. Unit-tested.
- `dashboard.js` — **pure** dashboard helpers (`toDateStr`, `daysUntil`, `isRealDate`,
  `upcomingAssessments`, which leaves out assessments without a real date,
  `semesterSpan`, `dailyLoad`, `nextStudyDay`, `countOverdue`,
  `perCourseProgress`, `dayLabel`, `shortDate` …), unit-tested in
  `dashboard.test.js`; reused by `CoursesView` for per-course progress.
- `today.js` — `localToday()`, the browser's local date as `YYYY-MM-DD`, and `useToday()`, which
  changes at midnight. Today, Schedule and Progress subscribe to it so date-dependent
  data and calculations refresh without remounting those screens or their editors. Every
  request that depends on the date sends it as `today` (see "Today's date" in
  `docs/API.md`); never compute it from the server.
- `warnings.js` — **pure** `warningLines(warnings)`: turns the API's
  `{ assessments, fix }` into the banner's lines and advice. Unit-tested.
- `courseColor.js` — one color for each course (see [tokens](#design-tokens--theming)).

---

## Keyboard

`CommandPalette` listens for the app-wide shortcuts: `⌘K` or `Ctrl+K`, `/`, `?`, and `g` followed
within a second by `t`, `s`, `r`, `c` or `p`. `RecallCard` listens for `Space` and `1` to `4`.

- Single keys do nothing while the student types or a dialog is open. Both files check this.
  Give a dialog `role="dialog"` and `aria-modal="true"`, or the shortcuts work behind it.
- A new shortcut also goes in `shortcutList()` in `lib/commands.js`, which `?` shows.

---

## Installable app — `frontend/public/`

- `manifest.webmanifest` and the icons let a browser install StudyOS.
- `sw.js` is registered only in production builds. Pages come from the network, with the last one
  as a fallback, so an update shows on the next load. Files in `/assets/` have a hash in their
  name and come from its cache. It leaves requests to the backend alone.
- Offline, or with the backend stopped, only the empty app opens. All data comes from the backend.
- `nginx.conf` tells browsers not to cache `sw.js` and the manifest.

---

## Styling conventions

- Token-driven, BEM-like class names (`.block`, `.block__part`, `.block--modifier`).
- The focus timer, recall, topic page, to-dos, command palette, grades, insights, and reminders
  with the calendar feed each have a section in `index.css` that closes with `/* end: … */`.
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
