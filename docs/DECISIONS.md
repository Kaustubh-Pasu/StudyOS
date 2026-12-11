# DECISIONS.md — StudyOS

Load this file when unsure about an architectural choice or being asked to
change the stack. These decisions are deliberate; don't suggest alternatives
unless explicitly asked to reconsider. The product spec is `brd.md`.

---

## Locked decisions

**Backend is Node.js + Express.**
One language across the stack (JS front and back) and a tiny surface area. Don't reach for FastAPI/Django/Nest.

**The user chooses the AI provider.**
Prompts, validation and retries live in `backend/src/services/ai.js`. It calls
`services/providers`, which picks an adapter from the saved settings. One adapter
covers every OpenAI-style API (OpenAI, Mistral, LM Studio, custom servers);
Anthropic, Gemini and Ollama have their own. Providers are described as data in
`providers/catalog.js`. Only Gemini has a default model (`gemini-2.5-flash`);
for the rest the user picks from the provider's live list.

**Storage is local JSON files under `backend/data/`.**
`courses/<id>.json`, `preferences.json`, `schedule.json`. This is a personal,
single-user, local tool — a database would be overhead. All writes are atomic
(write a `.tmp` file, then `rename` it into place) so a crash mid-write can't
corrupt a data file. Paths go through `backend/src/lib/paths.js`; don't build
`data/` paths by hand.

**No auth.**
StudyOS runs on your own machine for your own use. There are no accounts,
sessions, or tokens. Don't add Supabase/Auth.js/JWT.

**Frontend is Vite + React (plain JSX, no TypeScript).**
Match the existing style. All HTTP goes through `frontend/src/lib/api.js`
(`API_BASE`); components never hardcode the backend URL.

**The scheduler is deterministic, not LLM-generated.**
`backend/src/services/scheduler.js` `generateSchedule()` is a pure function:
given courses + preferences it lays concepts onto available days, front-loading
by assessment proximity, then module order, then difficulty. The LLM is used for
the *fuzzy* parts (parsing messy syllabi, scoring concept difficulty, and
understanding chat intent) — but the day-by-day plan is deterministic so it's
reliable, unit-testable, free to regenerate, and reproducible. Keep scheduling
logic out of the AI model.

**Regeneration preserves completed work.**
`generateSchedule` takes an optional `prevSchedule`; concepts already marked
complete are not re-scheduled. Rescheduling always starts from *today* — it never
lays tasks on past dates.

**Deployment is Docker Compose.**
A Node image for the backend and an nginx image serving the built frontend.
No secret is required: the AI provider can be chosen in Settings.

---

## Why these choices

- **Small adapters over a multi-provider library** — the app only sends text and
  reads JSON back, so a library such as the Vercel AI SDK would add many packages
  for little gain. An official SDK per provider would mean near-identical files.
- **No `openai` package** — current versions need Node 22 and the project runs on
  Node 20. The API is one streamed request. `undici` is used for it because
  Node's built-in `fetch` gives up after 5 minutes, too soon for slow local models.
- **Ollama's own API, not its OpenAI-style one** — only the native API can set the
  context size, and without it long syllabi are cut off with no warning.
- **The backend listens on this computer only** — there is no login, so anyone on
  the same network could otherwise read data or change the AI provider.
- **Local JSON over a database** — zero setup for someone cloning the repo, and
  the data model (a handful of documents keyed by date/id) doesn't need
  relational queries. Atomic writes cover the only real integrity risk.
- **Deterministic scheduler over "ask the LLM for a schedule"** — a rules-based
  engine gives consistent, explainable plans, costs nothing to re-run on every
  edit, and can be covered by fast unit tests. LLM-authored schedules would be
  non-reproducible and slow.
- **No TypeScript** — keeps the portfolio approachable and the toolchain minimal;
  the codebase is small enough that plain JSX stays readable.
