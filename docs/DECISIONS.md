# DECISIONS.md — StudyOS

Load this file when unsure about an architectural choice or being asked to
change the stack. These decisions are deliberate; don't suggest alternatives
unless explicitly asked to reconsider. The product spec is `brd.md`.

---

## Locked decisions

**Backend is Node.js 24 + Express.**
One language across the stack (JS front and back) and a tiny surface area. Don't reach for FastAPI/Django/Nest.
Node 24 is required (`engines`, both Dockerfiles, CI) because storage uses its built-in `node:sqlite`.

**The user chooses the AI provider.**
Prompts, validation and retries live in `backend/src/services/ai.js`. It calls
`services/providers`, which picks an adapter from the saved settings. One adapter
covers every OpenAI-style API (OpenAI, Mistral, LM Studio, custom servers);
Anthropic, Gemini and Ollama have their own. Providers are described as data in
`providers/catalog.js`. Only Gemini has a default model (`gemini-2.5-flash`);
for the rest the user picks from the provider's live list.

**Storage is SQLite, in `backend/data/studyos.db`.**
Courses, modules, concepts, assessments, preferences, the plan and finished work
live in one file, opened through Node 24's built-in `node:sqlite`. Only
`backend/src/db/index.js` requires it; everything else uses the `db/` modules.
The schema version is `PRAGMA user_version`, upgraded by an ordered `MIGRATIONS`
list. AI provider settings stay in `settings.json` (written atomically with a
`.tmp` file and a rename). Paths go through `backend/src/lib/paths.js`; don't
build `data/` paths by hand. See `docs/DATABASE.md`.

**No auth.**
StudyOS runs on your own machine for your own use. There are no accounts,
sessions, or tokens. Don't add Supabase/Auth.js/JWT.

**Frontend is Vite + React (plain JSX, no TypeScript).**
Match the existing style. All HTTP goes through `frontend/src/lib/api.js`
(`API_BASE`); components never hardcode the backend URL.

**The scheduler is deterministic, not LLM-generated.**
`backend/src/services/scheduler.js` is pure (no I/O, no clock, no randomness).
`buildPlan()` goes day by day from today over the available days. For each day
it orders the unfinished concepts by their module's next assessment after that
day, then module order, then the concept order the student confirmed, with
difficulty deciding only between courses at the same point (concepts with no
upcoming assessment last), and fills the day until the hours are used. `services/planner.js` loads
the data, runs it and saves the result. The LLM is used for the *fuzzy* parts
(parsing messy syllabi, scoring concept difficulty, and understanding chat
intent) — but the day-by-day plan is deterministic so it's reliable,
unit-testable, free to regenerate, and reproducible. Keep scheduling logic out of
the AI model.

**Rescheduling never loses finished work, and never drops unfinished work.**
The plan and finished work are separate tables. A rebuild replaces the plan and
never writes to finished work. It starts from the student's *today* and places
every unfinished concept (there is no cutoff); missed days simply move forward.
Work finished today counts against today's hours. A concept longer than the daily
hours gets a day to itself, the one case where a day exceeds the limit.

**A course is edited as a draft and saved whole.**
One editor is used for the first review and for later corrections. Nothing is stored until
Save, which sends the whole outline to `PUT /courses/:id/outline`; the edit and the new plan
are one transaction. Removed topics and dates must be listed, and a save made from an old
version is refused, so an old tab or a faulty request can't delete finished work. The design
is in `docs/superpowers/specs/2026-12-13-phase-4-files-and-editing-design.md`.

**A file only suggests changes.**
A file added to a course is read together with the editor's draft, and the student chooses what
to add. Nothing is stored until Save. The AI's answer can't express a removal or a rename, and
`services/suggestions.js`, which is pure, checks every label in it. When the file has another
date for an assessment, the student's date stays selected. Only the file's name and the time are
kept.

**Photos are converted in the browser, and checked before a model invents something.**
The browser turns every photo into an upright JPEG of at most 2,000 pixels, without its location
data, so every provider gets a kind it can read. HEIC is opened by the browser itself where it can
(Safari), and otherwise by `heic-to`, a 3 MB file that is only loaded then. Models that can't
read images are caught before or after they answer (`docs/AI_PROMPTS.md`). Photos aren't kept.

**No AI provider is preselected.**
Until one is chosen, nothing is sent anywhere. The plan, the calendar, replanning from today and
the sample semester work without one.

**The student's hours are kept, and impossible plans are reported.**
If the work before an assessment won't fit in the daily hours, the plan doesn't
quietly exceed them. `GET /schedule/warnings` names the assessments affected and a
fix found by running the scheduler: reschedule, a number of hours (half-hour
steps, up to 12), or "add study days or focus on the most important concepts".

**"Ahead" means finishing 7 days before each assessment.**
StudyOS stores assessment dates, not class dates, so it can't know when class
covers a module. For an "ahead" course the planner aims 7 days before each
assessment. This moves that course's work earlier relative to other courses; with
a single course the plan is unchanged, because work is already placed as early as
possible. If aiming early would make more concepts miss an assessment, the plan is
built without it.

**The student can export, import and delete everything from Settings.**
The export is one versioned JSON file without AI settings or API keys. An import
either replaces everything, restoring the plan as exported, or adds chosen courses
and replans from today without touching existing courses, finished work or hours.
Files are checked in full, then written in one transaction. There is no undo;
exporting first is the way back. The design is in
`docs/superpowers/specs/2026-12-12-own-your-data-design.md`.

**"Today" is the browser's date.**
The browser sends its local date as `today`; a malformed one is a 400 and a missing
one falls back to the server's local date. The server's clock can't be trusted
here because Docker runs in UTC.

**Deployment is Docker Compose.**
A Node 24 image for the backend and an nginx image serving the built frontend.
Both ports are published on `127.0.0.1` only, since there is no login. No secret
is required: the AI provider can be chosen in Settings. GitHub Actions runs the
backend and frontend tests, the frontend build and a Docker build on every pull
request and push to `main`.

**There is no desktop app.**
An Electron app for macOS existed until December 2026. Its Node lacked `node:sqlite`, and
Docker already runs StudyOS locally on every system, so it was removed instead of upgraded.

---

## Why these choices

- **Small adapters over a multi-provider library** — the app only sends text and
  reads JSON back, so a library such as the Vercel AI SDK would add many packages
  for little gain. An official SDK per provider would mean near-identical files.
- **No `openai` package** — the API is one streamed request. `undici` is used for it because
  Node's built-in `fetch` gives up after 5 minutes, too soon for slow local models.
- **`heic-to`, unmodified and in a file of its own** — converting on the server would need a native
  library in the Docker image. It is under the LGPL, which asks that people can replace it; that is
  why it isn't bundled with the app's own code. Its license is in
  `frontend/public/third-party-licenses.txt`.
- **Ollama's own API, not its OpenAI-style one** — only the native API can set the
  context size, and without it long syllabi are cut off with no warning.
- **The backend listens on this computer only** — there is no login, so anyone on
  the same network could otherwise read data or change the AI provider.
- **Requests for any other host name are refused** — a website can point its own
  domain at `127.0.0.1` (DNS rebinding). The browser then treats StudyOS as part of
  that site, so CORS doesn't protect it, and the site could read, export or delete
  everything. The `Host` header still shows the site's name, so `lib/localOnly.js`
  checks it. People who run StudyOS on their own server list its exact names in
  `ALLOWED_HOSTS`. There is no wildcard, because it would bring the problem back.
  The trade-off is that anyone already opening it from another computer must set
  this after updating.
- **Requests from other websites are refused, not only hidden from them** — CORS stops a
  site from reading an answer, but a form on any page can still send a file, and that
  created courses and spent AI credit. `lib/ownPagesOnly.js` checks the `Origin` header
  of everything except `GET` and `HEAD`, so a new route is covered without anyone
  remembering it. `null` is refused, because any site can hide its origin that way. A
  missing header is accepted, because `curl` sends none. `GET` is left out because any
  site can send one without `Origin` anyway and can't see the answer, and because
  browsers send `Origin` for the app's own scripts, which must load behind a proxy that
  replaces `Host`. So a `GET` route must never change anything or call the AI.
- **SQLite over JSON files** — the JSON files kept finished work only inside the
  schedule, so rebuilding the schedule could erase it, and one failed write could
  leave courses, preferences and schedule out of step. In SQLite the plan and
  finished work are separate tables, and a rebuild, a course delete or a
  preference change is one transaction that either happens in full or not at all.
  It is still a single local file with nothing to install or run.
- **`node:sqlite` on Node 24, not `better-sqlite3` on Node 20** — nothing extra
  to install or compile. Node 20 is out of support and `better-sqlite3`'s current
  version needs Node 22+. The trade-off is that Node still labels `node:sqlite` a
  release candidate; it was checked under Jest 29 and in `node:24-alpine`.
- **Finished work in its own table, not a flag in the plan or the course** — a
  rebuild that only replaces `plan` can't write to `completions` even by mistake.
  A flag on the concept inside the course would be lost whenever the course's
  concept list is saved.
- **Keep the student's hours and warn, rather than exceed them** — a plan with
  8-hour days looks normal but isn't one a student can follow. The warning is
  explicit and tells the student what to change.
- **A one-time import, with the old files kept** — an existing install is
  upgraded on first start without anyone doing anything, and the originals stay
  as a fallback. If an old file can't be read, startup stops and names it,
  because skipping it could lose a course unnoticed.
- **One whole save over a route per edit** — the student sees every change before it
  counts, and the plan is rebuilt once instead of after each edit. The trade-off is that
  the save has to check for old versions and missing topics.
- **A hash as the course version, not a counter column** — it needs no schema change and
  can't get out of step with what is stored. Finishing a topic doesn't change it, so
  marking work done never blocks an open editor.
- **The AI matches topics by label, and code also compares names** — comparing names alone would
  add "Big-O" beside "Asymptotic analysis". The trade-off is that a weaker model matches some
  topics or dates wrongly, so the review shows what each was matched to.
- **File names in exports without a new format version** — the field is optional, so old exports
  still import and older versions of StudyOS can read new ones. A higher number would make them
  refuse the whole file.
- **JSON export over a copy of `studyos.db`** — it is readable, can hold a single
  course to add, and can be checked field by field. Opening a database file someone
  else sent is harder to do safely. The trade-off is keeping our own checks.
- **A format version separate from the schema version** — a schema change then
  doesn't make old exports unreadable.
- **Finished work left out when adding courses** — the file may be a classmate's,
  and their progress shouldn't count as yours. A checkbox includes it.
- **Deleting empties the database instead of removing the file** — with no
  database, the next start would count as a new install and import any old JSON
  files left behind.
- **Deterministic scheduler over "ask the LLM for a schedule"** — a rules-based
  engine gives consistent, explainable plans, costs nothing to re-run on every
  edit, and can be covered by fast unit tests. LLM-authored schedules would be
  non-reproducible and slow.
- **No TypeScript** — keeps the portfolio approachable and the toolchain minimal;
  the codebase is small enough that plain JSX stays readable.
