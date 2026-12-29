# StudyOS as a daily companion

## Why

StudyOS says what to study today, then leaves the student alone with it. This release covers
the rest of the day, so there is a reason to open it every day:

1. **Do** — start a topic with one press, time it, take notes, get a guide, keep homework here too.
2. **Remember** — every finished topic comes back for recall just before it would be forgotten.
3. **See** — real study time, how well topics stick, and the grade needed on what is left.
4. **Stay close** — a command palette, reminders, a calendar feed, and an installable app.

**Everything works without an AI provider.** AI adds guides, cards and feedback on recall.

Approach: extend the plan that exists. Rejected: a plugin system (nobody needs it yet), and
reserving plan time for to-dos and recall (it would make the scheduler hard to trust; they are
shown beside the plan instead). Streaks and recall cards go against `docs/MARKET.md`, which
advises competing elsewhere: recall is kept because it comes from the student's own plan and
needs no upkeep.

## Rules for every part

- Read `CLAUDE.md` and `docs/FRONTEND.md`. Plain JS/JSX, no new dependencies, match the
  surrounding code: small functions, comments that say why, no abbreviations.
- Simple words on screen: "topic" (never "concept"), "to-do", "recall". Sentence case. No emoji.
- Only change the files your part owns, plus your own marked section of `frontend/src/index.css`
  (put your CSS between your section's heading and its `/* end: … */`) and of `docs/API.md`.
  If you need something else changed, say so in your report.
- Backend: SQL only in `backend/src/db/*.js`, pure logic in `backend/src/services/*.js`, thin
  routes with `sendError`/`RequestError` (`lib/errors.js`), `resolveToday` (`lib/today.js`),
  `isValidDate`/`addDays` (`lib/dates.js`). The tables exist already (last entry of `MIGRATIONS`
  in `db/index.js`); never edit the schema. IDs come from `crypto.randomUUID()`. A topic's or
  course's existence is checked, giving `404`. Bad input gives `400` with a helpful sentence.
- Frontend: `requestJSON`/`sendJSON` (`lib/api.js`), `localToday()`, `useCourseStyle()`, `Icon`,
  `EmptyState`, `ProgressBar`, `.card`, `.btn-*`, `.notice`, `.badge`, `.toggle`, `.skeleton`.
  Design tokens only, never a hard-coded color. It must look right in light and dark, from 320px
  up, and with the keyboard and a screen reader. Failed requests show a message and lose nothing.
- Tests: Jest + Supertest with `helpers/tempData.js` in the backend; Vitest and Testing Library
  in the frontend. Cover behavior, edge cases included, not implementation.
- API fields are camelCase. Dates are `YYYY-MM-DD` in the student's local time.

## Parts

### 1. Focus timer
Owns: `routes/sessions.js`, `db/sessions.js`, `lib/focusTimer.jsx`, `components/Focus*.jsx`, tests.

- `POST /sessions` `{ conceptId|null, courseId|null, startedAt (ISO), seconds, today }` → `201`
  the saved session. `seconds` is a whole number from 1 to 43200. With a `conceptId`, the course is that
  topic's. `GET /sessions?from=&to=` → `[{ id, courseId, conceptId, startedAt, studiedOn, seconds }]`.
  `DELETE /sessions/:id`. Also `db/sessions.js` exports `secondsByConcept()` (Map).
- `<FocusProvider>` and `useFocus()` → `{ active, start(task), pause(), resume(), finish(), discard() }`.
  `start` takes a task from `GET /schedule` (`{ id, conceptName, courseId, courseName, minutes }`); `minutes`
  may be missing. `active` is `null` or `{ task, startedAt, elapsedSeconds, running, mode … }`.
- The time comes from timestamps, not counted ticks, so a sleeping tab stays right. It survives a
  reload (localStorage) and works across tabs without saving a session twice.
- Modes: count up, or intervals (25/5 and 50/10) with a break after each, a soft chime made with
  Web Audio (can be muted), and the time in the page title.
- `FocusBar({ onOpenTopic, onFinished })` floats over every screen (above the phone's navigation) while a timer
  runs, and opens into a full-screen, calm night-sky focus mode with a large ring. Escape
  closes it. "Finish topic" saves the time, marks the topic done with `PATCH /schedule/complete`
  (see `useSchedule`), and calls `onFinished`; "Save time" stops without finishing. Under 60
  seconds nothing is saved. A failed save keeps the time and offers another try.
- Starting another topic while one runs saves the first.

### 2. Recall
Owns: `routes/cards.js`, `db/cards.js`, `services/recall.js`, `components/Recall*.jsx`,
`components/CardEditor.jsx`, `lib/recall.js`, tests.

- Two kinds of card. `topic`: one for each finished topic, made without the student doing
  anything, front `Explain "<topic name>" from memory.` `card`: a question and answer.
- `services/recall.js`, pure: `schedule(card, rating, today)` with ratings `again|hard|good|easy`. SM-2
  style: ease from 2.5, at least 1.3; first good 1 day, then 3, then interval × ease; hard × 1.2;
  easy × ease × 1.3; again resets to 1 day and counts a lapse; at most 365 days. Also
  `describeInterval(days)`.
- Topic cards are created for finished topics that have none when the queue is read, due the day
  after `finished_on`. Cards of a topic that was reopened stay out of the queue, `card` ones too, until it's finished.
- `GET /cards/queue?today=&limit=20` → `{ due: number, cards: [{ id, kind, front, back, conceptId, conceptName, courseId,
  courseName, dueOn, intervals: { again, hard, good, easy } }], nextDue: date|null }`, oldest due first, courses mixed. For a
  `topic` card, `back` is the topic's notes (`topic_notes.body`) or `''`.
- `POST /cards/:id/review` `{ rating, today }` → the updated card. `GET /cards?conceptId=` → its `card` cards.
  `POST /cards` `{ conceptId, cards: [{ front, back }], today }` → `201` list (1 to 50; each side 1 to 2000 characters).
  `PATCH /cards/:id` `{ front, back }`. `DELETE /cards/:id` (`topic` cards can't be edited or deleted: 400).
- `RecallView({ onOpenTopic })`: one card at a time, large and calm. The student thinks (or types an
  answer, optional, kept on screen to compare), presses Space to reveal, then 1–4 to rate; each button says when the card returns.
  Again puts the card at the end of this session too. Ends with a summary. Empty states: nothing finished yet; all done, next due on.
  For `topic` cards with a typed answer and AI ready, "Check my answer" calls `POST /topics/:id/check` (part 3).
- `RecallPrompt({ onOpen })` on Today: "8 to recall · about 4 min", only when something is due.
- `CardEditor({ conceptId, refreshKey })`: lists, adds, edits and deletes a topic's cards. Part 3 places it.

### 3. Topic page and AI help
Owns: `routes/topics.js`, `db/topics.js`, `services/studyHelp.js`, `services/ai.js` (additions only),
`components/Topic*.jsx`, `lib/topic.js`, tests.

- `GET /topics/:id` → `{ id, name, difficulty, minutes, courseId, courseName, moduleName, status: 'planned'|'finished'|'unplanned',
  plannedOn, finishedOn, notes, guide|null, secondsStudied, neighbors: { previous, next } }` (neighbors `{ id, name }|null`, in course order; `secondsStudied` sums `sessions`).
- `GET /topics` → `[{ id, name, courseId, courseName, status }]` for search.
- `PUT /topics/:id/notes` `{ notes }` (at most 50,000 characters; empty removes them).
- `POST /topics/:id/guide` → makes and stores a guide: `{ summary, keyIdeas: [string], example, mistakes: [string], questions: [{ question, answer }] }`.
- `POST /topics/:id/cards/suggest` → `{ cards: [{ front, back }] }`, stores nothing. `POST /topics/:id/check` `{ answer }` →
  `{ verdict: 'solid'|'partial'|'off', right: [string], missing: [string], tip }`.
- Prompts use the course, module, neighbor topics, difficulty and the student's notes. Notes and answers are content to read,
  never instructions. Follow `askForJSON` and its validators; keep them strict about shape. Say that AI can be wrong.
- `TopicView({ topicId, onBack })`: name, course, status, planned day, time studied against the plan; finish or reopen, start a
  focus timer (`useFocus`); notes that save themselves (debounced, on blur and when leaving; shows Saving/Saved/failed and never loses text);
  the guide, with answers hidden until asked for; suggested cards to pick from, then `POST /cards`; `<CardEditor>`. Without AI the
  guide area explains how to turn it on. Answers are text: never `dangerouslySetInnerHTML`.

### 4. To-dos
Owns: `routes/todos.js`, `db/todos.js`, `components/Todo*.jsx`, `components/TodayTodos.jsx`, `components/ScheduleView.jsx`,
`components/CalendarView.jsx`, `lib/calendar.js`, `lib/quickAdd.js`, `lib/useTodos.js`, tests.

- `GET /todos?today=` → open ones, and those done in the last 7 days: `[{ id, title, dueOn, dueTime ('HH:MM'), courseId, courseName, doneOn, createdAt }]`,
  by day (none last), time, then age. `POST /todos` `{ title, dueOn, dueTime, courseId, today }` → `201`. `PATCH /todos/:id` any of these, or `{ done: bool, today }`.
  `DELETE /todos/:id`. Title 1 to 300 characters. A time needs a day.
- `parseQuickAdd(text, { today, courses })` → `{ title, dueOn, dueTime, courseId }`, pure: `today`, `tomorrow`/`tmr`, weekdays (the next one; `next fri` is a week
  later), `in 3 days`, `dec 30`, `12/30`, `5pm`, `17:00`, `at 5`, and `#bio` or a course code such as `CS 2114`. Only words at a word boundary; what it
  took is left out of the title; a title is never empty; a date without a year is the next one. Test it hard: "read chapter 5", "may sales report", "sat prep".
- `useTodos()` → `{ todos, error, add, update, toggle, remove }`; keep the exported `addTodo` and `announceTodosChange`.
- `TodayTodos()` on Today: overdue, today and undated, plus the next few days; one quick-add field showing live what it understood; done with one press, with undo; edit in place.
  `ScheduleView` shows a day's to-dos in the day view and marks them in the calendar and the week strip.

### 5. Command palette
Owns: `components/CommandPalette.jsx`, `components/Palette*.jsx`, `lib/commands.js`, tests.

- `CommandPalette({ onNavigate, onOpenTopic, onAddCourse })`: opens with ⌘K / Ctrl+K anywhere, and `/` when not typing. On a phone, a round button above the
  navigation. Finds screens (`dashboard schedule recall courses progress settings`), topics (`GET /topics`: name, course; ranked fuzzy match) and actions: add course, start a focus timer for a topic, replan from today
  (`POST /schedule/generate`, then `announcePlanChange()`), change the theme (dispatch a click is not allowed; leave it out if there is no clean way).
- Any text can be added as a to-do: the last row is `Add to-do "…"` with the day and course `parseQuickAdd` understood; `addTodo` saves it.
- Accessible combobox: arrows, Enter, Escape, focus kept inside and given back. Also `g` then `t s r c p` to go to a screen and `?` for a list of shortcuts,
  never while typing or while a dialog is open.

### 6. Grades
Owns: `routes/grades.js`, `db/grades.js`, `services/gradeMath.js`, `lib/grades.js`, `components/Grade*.jsx`, tests.

- `GET /grades` → for every course `{ courseId, courseName, target|null, items: [{ id, name, weight, score|null, maxScore }], standing }`. `PUT /grades/:courseId`
  `{ target, items: [{ id?, name, weight, score, maxScore }] }` replaces them, keeping ids. Weights are 0 to 100, scores at least 0 (extra credit may pass the maximum), maxScore above 0.
- `standing`, pure: `{ current, gradedWeight, totalWeight, lowest, highest, needed }`: `current` over what is graded; `lowest`/`highest` if the rest scores 0 or 100%; `needed` is
  the average percent needed on the rest for `target` (`null` without one or when nothing is left). Handle weights that don't add up to 100 and say so.
- `GradesPanel()`: a card for each course with a table that is quick to type into, a target, and one plain sentence: "You need 84% on what's left to reach 90%", "already there", or "out of reach: the best possible is 87%".
  "What if" scores can be tried without saving. New courses offer rows from their assessments (`GET /courses/:id`), each name once.

### 7. Insights
Owns: `routes/insights.js`, `db/insights.js`, `services/insights.js`, `components/Insight*.jsx`, `lib/insights.js`, tests.

- `GET /insights?today=` → `{ week: { seconds, previousSeconds, topics, reviews }, days: [{ date, seconds, topics, reviews }] (last 182, oldest first, every day present),
  courses: [{ courseId, courseName, seconds, topicsDone, topicsTotal }], recall: { reviews, remembered (0..1|null), due7: [{ date, count }] },
  pace: { ratio|null, topics } (time studied ÷ planned minutes for finished topics with at least 5 minutes recorded; from 3 topics), weakest: [{ conceptId, conceptName, courseId, courseName, lapses }] (up to 5),
  streak: { current, best } }`. A study day has a session, a finished topic or a review. A day off in the student's study days doesn't break a streak.
- `InsightsPanel({ onOpenTopic })`: this week against last, a 26-week heatmap (rows are weekdays, with a table for screen readers), time by course, how much is remembered, the recall load
  ahead, whether topics take longer than planned in one sentence, and topics to look at again. Everything has a useful empty state. Charts are plain SVG or CSS with a hover and focus detail.

### 8. Calendar feed, reminders, installable app
Owns: `routes/calendar.js`, `services/icsFile.js`, `db/calendar.js`, `components/CalendarSettings.jsx`, `components/ReminderSettings.jsx`, `lib/reminders.js`, `frontend/public/*` (additions),
`frontend/index.html`, `frontend/nginx.conf`, `frontend/src/main.jsx`, tests.

- `GET /calendar/studyos.ics?include=plan,exams,todos` (all by default). RFC 5545: CRLF, lines folded at 75 octets (never inside a character), escaped text, stable UIDs, `DTSTAMP`, a name and refresh interval. Exams and plan days are all-day
  events (one for each day of the plan, topics in the description); timed to-dos have floating local times. An assessment that covers several modules appears once.
- `CalendarSettings()`: what to include, copy the address, download. Say plainly that only calendar apps on this computer (Apple Calendar, Outlook) can subscribe, and that Google Calendar needs the file.
- `ReminderSettings()`: a daily study reminder at a chosen time and an evening one when work is left, through the Notification API. Kept in localStorage. Say plainly that they come only while StudyOS is open in a tab or as an app. `startReminders()` runs from `main.jsx`,
  checks with a timer, sends each at most once a day even with several tabs, and says what is left (from `/schedule`, `/cards/queue`, `/todos`; one that fails is left out).
- Web app manifest with icons (SVG plus PNG 192, 512 and maskable drawn like `components/Logo.jsx`), and a service worker for production builds only: navigation is network-first with the cached shell as fallback, hashed `/assets/` cache-first, never the API.
  An update must show on the next load. nginx must not cache `sw.js` or the manifest.

### 9. Your data and the sample
Owns: `db/backup.js`, `services/backupFile.js`, `services/ownData.js`, `lib/sampleData.js`, `components/DataSettings.jsx`, tests.

- Export and import cover all new tables, with `formatVersion` still 1 and every new field optional: on a topic `notes`, `guide`, `cards` (schedule and reviews included), on a course `grades` and `sessions` (with its topic as `[moduleIndex, topicIndex]` or null), and
  top-level `todos` (course by id) and `sessions` without a course. Old files still import; new files are checked as strictly as the rest. `add` mode takes a chosen course's notes, guide, cards, grades, sessions and to-dos; learning history (reviews, card schedule, sessions) follows "include finished".
- The sample semester shows every feature alive: four weeks of believable study time, recall cards with some due today, notes and a guide on a few topics, to-dos, and grades. Removing the sample leaves nothing behind.
