# StudyOS Desktop (Electron) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan. This plan is split into **three parallel workstreams** (A: backend, B: frontend, C: desktop) that touch **disjoint directories** and can be built simultaneously. The **Shared Contract** section is the interface between them — implement to it exactly.

**Goal:** Package the existing StudyOS web app as a fully self-contained macOS desktop application — double-click to launch, no terminal, no separate server, backend and data bundled inside the app.

**Architecture:** A thin Electron shell (`desktop/`) launches the **existing, unmodified-in-spirit** Node/Express backend as a child process (`utilityProcess.fork`), pointing its data directory at macOS `userData` and telling it to also serve the built React frontend as static files. Because the backend serves the frontend, the app runs **same-origin** — the window loads `http://127.0.0.1:<port>/`, and every API call is a relative path, so **no CORS and no cross-origin plumbing are needed**. The Gemini API key is entered once in an in-app Settings screen and stored in the user's data directory (there is no `.env` in a packaged app).

**Tech Stack:** Electron 31 + electron-builder (new), existing Vite 5 / React 18 frontend, existing Node 20 / Express 4 backend, Google Gemini. No TypeScript. No new backend/frontend runtime dependencies.

## Global Constraints

- **Stack unchanged:** frontend stays Vite+React (plain JSX), backend stays Node+Express. Electron is an additive *packaging* target only. (Directed by the user — satisfies CLAUDE.md "do not change the stack without being told".)
- **No TypeScript.** Plain JS/JSX matching surrounding style exactly.
- **All Gemini calls stay in `backend/src/services/gemini.js`.** No other file imports `@google/generative-ai`.
- **All data-file paths go through `backend/src/lib/paths.js`.** Never build `data/` paths by hand.
- **Atomic writes:** write to a `.tmp` file, then `rename` into place.
- **No hardcoded secrets, URLs, or model names.** Model stays `process.env.GEMINI_MODEL || 'gemini-2.5-flash'` (now also overridable via settings).
- **Bind to `127.0.0.1` only** (loopback), never `0.0.0.0`.
- **Node 20**, macOS target.

---

## Architecture at a glance

```
┌─────────────────────────── StudyOS.app ───────────────────────────┐
│  Electron main process (desktop/main.js)                          │
│    1. app.setName('StudyOS')  → userData = ~/Library/Application   │
│                                  Support/StudyOS                   │
│    2. pick a free port P                                          │
│    3. utilityProcess.fork(backend/src/index.js, env:{             │
│         PORT=P, DATA_DIR=userData, FRONTEND_DIST=<bundled dist>}) │
│    4. poll GET http://127.0.0.1:P/health until 200               │
│    5. BrowserWindow.loadURL('http://127.0.0.1:P/')               │
│                                                                   │
│  Forked backend (Express)  ── same origin ──►  React frontend     │
│    • serves FRONTEND_DIST statically (+ SPA fallback)            │
│    • /upload /chat /preferences /schedule /courses (existing)    │
│    • /health, /settings (new)                                    │
│    • reads Gemini key from DATA_DIR/settings.json (or env)       │
│    • all JSON data in DATA_DIR (userData) — bundle stays read-only│
└───────────────────────────────────────────────────────────────────┘
```

---

## Shared Contract (the interface between all three workstreams)

Everything below is a hard interface. Implement to it exactly; do not invent alternatives.

### C1. Backend environment variables
| Var | Meaning | Default (dev) |
|---|---|---|
| `PORT` | port to listen on | `3001` (already supported) |
| `DATA_DIR` | absolute path for all JSON data | `cwd()/data` (already supported) |
| `FRONTEND_DIST` | absolute path to a built frontend to serve statically. **If unset, backend serves no static files** (current dev behavior is unchanged). | unset |
| `GEMINI_MODEL` | optional model override | `gemini-2.5-flash` |

### C2. New backend HTTP endpoints
- `GET /health` → `200 {"ok":true}` as soon as the server is listening.
- `GET /settings` → `200 {"hasGeminiKey": <boolean>, "model": <string|null>}`. **Never returns the raw key.**
- `PUT /settings` with JSON body `{"geminiApiKey": "<string>", "model": "<string optional>"}` → validates, writes `DATA_DIR/settings.json` atomically, responds `200 {"hasGeminiKey": true, "model": <string|null>}`. Empty/whitespace key → `400 {"error":"..."}`.

### C3. Settings file
- Path: `settingsFilePath()` added to `paths.js` → `path.join(dataDir(), 'settings.json')`.
- Shape: `{"geminiApiKey": "<string>", "model": "<string>"?}`. `model` optional.

### C4. Gemini key resolution (in `gemini.js`, evaluated per call — NOT at module load)
1. `settings.json.geminiApiKey` if present and non-empty, else
2. `process.env.GEMINI_API_KEY` if present and non-empty, else
3. throw `Error('Gemini API key not set. Add it in Settings.')` with `err.status = 400`.
- Model resolution per call: `settings.json.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash'`.

### C5. Frontend → backend origin
- The desktop frontend is built with **`VITE_API_BASE=''`** (empty string) so `API_BASE === ''` and every call is a same-origin relative path (`fetch('/preferences')`). **`api.js` already supports this** (`import.meta.env.VITE_API_BASE ?? 'http://localhost:3001'` — empty string is kept, not replaced). No change to `api.js`.
- The frontend must degrade gracefully when no key is set: on load, call `GET /settings`; if `hasGeminiKey` is false, show a visible nudge directing the user to Settings.

### C6. Desktop → backend launch
- `utilityProcess.fork(indexPath, [], { env: { ...process.env, PORT, DATA_DIR, FRONTEND_DIST, NODE_ENV: 'production' }, stdio: 'pipe' })`.
- Readiness: poll `GET http://127.0.0.1:<PORT>/health` (≤ ~20 s) before loading the window.
- Kill the child on `before-quit` / `will-quit` so no orphan process survives.

---

## Workstream A — Backend (`backend/` only)

**Owner agent works only inside `backend/`.** Do not touch `frontend/`, `desktop/`, or root files.

**Files:**
- Modify: `backend/src/lib/paths.js` — add `settingsFilePath()`; export it.
- Modify: `backend/src/services/gemini.js` — replace module-load client with a per-call `getClient()` that resolves the key/model from settings→env (Contract C4).
- Create: `backend/src/routes/settings.js` — `GET`/`PUT /settings` (Contract C2/C3).
- Modify: `backend/src/index.js` — mount `settingsRouter`; add `GET /health`; when `FRONTEND_DIST` is set, `express.static` it plus SPA fallback to `index.html`.
- Create: `backend/src/__tests__/settings.test.js` — Supertest coverage for the new routes.
- Modify: `backend/src/__tests__/gemini.test.js` **only if** existing tests assume module-load key behavior (adapt, don't break).
- **Audit:** `backend/src/routes/upload.js` multer config — if it writes uploads to a relative/`cwd`-based folder, change it to `multer.memoryStorage()` or `os.tmpdir()` so uploads work when `cwd` is read-only in the packaged app. (Read the file first; only change if needed.)

**Interfaces produced (consumed by C & B):** env vars C1, endpoints C2, file C3, key resolution C4.

### Task A1 — `settingsFilePath()` in paths.js
- [ ] Add, mirroring existing helpers:
```js
function settingsFilePath() {
  return path.join(dataDir(), 'settings.json');
}
```
- [ ] Export it in `module.exports`.
- [ ] No dedicated test needed (covered via A3).

### Task A2 — Lazy, settings-aware Gemini client
- [ ] Replace the module-level `const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);` with a per-call resolver. Example shape:
```js
const fs = require('fs');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { settingsFilePath } = require('../lib/paths');

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFilePath(), 'utf8'));
  } catch {
    return {};
  }
}

function resolveApiKey() {
  const s = readSettings();
  const key = (s.geminiApiKey && s.geminiApiKey.trim()) || (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
  if (!key) {
    const err = new Error('Gemini API key not set. Add it in Settings.');
    err.status = 400;
    throw err;
  }
  return key;
}

function resolveModelName() {
  const s = readSettings();
  return s.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

function getModel(extra = {}) {
  const client = new GoogleGenerativeAI(resolveApiKey());
  return client.getGenerativeModel({ model: resolveModelName(), ...extra });
}
```
- [ ] Update `parseSyllabus`, `parseModuleSupplement`, `chatSetup`, `chatReschedule` to call `getModel({ systemInstruction })` instead of the module-level `genAI.getGenerativeModel(...)`. Keep all prompt logic identical.
- [ ] `export`/`module.exports` unchanged (still only the four public functions).

### Task A3 — `/settings` route + `/health`
- [ ] `backend/src/routes/settings.js` mirroring `preferences.js` style, using atomic write (tmp+rename). `GET` returns `{hasGeminiKey, model}` (no raw key). `PUT` validates non-empty `geminiApiKey`, merges into existing settings, writes atomically.
- [ ] In `index.js`: `app.use('/settings', settingsRouter);` and `app.get('/health', (_req,res)=>res.json({ok:true}));`.

### Task A4 — Serve frontend when `FRONTEND_DIST` set
- [ ] In `index.js`, after the API routes:
```js
if (process.env.FRONTEND_DIST) {
  const dist = process.env.FRONTEND_DIST;
  app.use(express.static(dist));
  app.get('*', (req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}
```
(Place the catch-all AFTER all API routers so it never shadows them. `require('path')` at top.)

### Task A5 — Tests + green
- [ ] `settings.test.js`: PUT then GET round-trip; PUT rejects empty key (400); GET with no file → `hasGeminiKey:false`. Use a temp `DATA_DIR` (set `process.env.DATA_DIR` to an `fs.mkdtempSync` dir in the test), following the existing tests' pattern.
- [ ] `cd backend && npm test` → all green. Commit is handled by the integrator; leave the working tree clean and report what changed.

---

## Workstream B — Frontend (`frontend/` only)

**Owner agent works only inside `frontend/`.** Do not touch `backend/`, `desktop/`, or root files.

**Files:**
- Create: `frontend/src/components/Settings.jsx` — key entry form (GET/PUT `/settings`).
- Modify: `frontend/src/App.jsx` — add `SETTINGS` view, render `<Settings/>`, add `onViewSettings` handler, track `hasGeminiKey`, show a nudge banner when false.
- Modify: `frontend/src/components/Nav.jsx` — add a "Settings" entry calling `onViewSettings`.
- Modify: `frontend/src/index.css` — minimal styles for the settings form + nudge (functional only; visuals are explicitly out of scope for now).
- Create: `frontend/src/components/Settings.test.jsx` — Vitest render/behavior test (mock `fetch`).
- **Do NOT modify `frontend/src/lib/api.js`** — same-origin already works via empty `VITE_API_BASE` (Contract C5).

**Interfaces consumed:** `GET /settings` → `{hasGeminiKey, model}`; `PUT /settings` body `{geminiApiKey, model?}`. All calls use `API_BASE` from `lib/api.js` (Contract C5) — e.g. `fetch(`${API_BASE}/settings`, ...)`.

### Task B1 — Settings component
- [ ] Password-type input for the key, optional model input, Save button. On mount, `GET ${API_BASE}/settings` to show whether a key is already set (show "A key is saved" state without revealing it). On save, `PUT ${API_BASE}/settings` with `{geminiApiKey, model}`; on success call an `onSaved` callback and show confirmation; on failure show the error message.
- [ ] Follow the fetch/error/loading idiom used in existing components (read `CoursesView.jsx` or `SetupChat.jsx` first to match style).

### Task B2 — Wire into App + Nav + nudge
- [ ] Add `SETTINGS: 'settings'` to `VIEWS`. Render `<Settings onSaved={...}/>` for that view.
- [ ] Add `onViewSettings` prop to `Nav` and a button; pass a handler from `App` that `setView(VIEWS.SETTINGS)`.
- [ ] In `App`, add `hasGeminiKey` state; in `refresh()`, also `GET ${API_BASE}/settings` and set it. When false, render a small banner above the main content: "Add your Gemini API key in Settings to enable syllabus parsing and chat." with a button that opens Settings. When Settings saves successfully, flip `hasGeminiKey` true.

### Task B3 — Test + green
- [ ] `Settings.test.jsx`: mock `fetch`; assert it loads current state, and that Save issues a `PUT` with the entered key. Follow existing Vitest tests' pattern.
- [ ] `cd frontend && npm test` → green. Leave tree clean; integrator commits.

---

## Workstream C — Desktop / Electron (`desktop/` only — all new)

**Owner agent creates only the `desktop/` directory.** Do not modify `backend/`, `frontend/`, or root files (the integrator wires root `.gitignore`, README, and scripts).

**Files (all created):**
- `desktop/package.json` — name `studyos-desktop`, Electron + electron-builder, scripts.
- `desktop/main.js` — app lifecycle, free-port pick, `utilityProcess.fork` of the backend, `/health` poll, `BrowserWindow`.
- `desktop/preload.js` — minimal; `contextIsolation: true`, `nodeIntegration: false`. May expose `window.studyos = { version }` only. (No API-base injection needed — same origin.)
- `desktop/electron-builder.yml` (or `build` key in package.json) — mac dmg target; bundle backend + frontend dist as resources.
- `desktop/scripts/prepare-resources.mjs` — stages the backend (prod deps) and frontend build into `desktop/resources/` before packaging (see Task C4).
- `desktop/build/icon.icns` — placeholder icon (generate a simple solid-color 512×512 → `iconutil`, or omit and let electron-builder use its default; visuals out of scope).
- `desktop/.gitignore` — ignore `node_modules/`, `dist/`, `resources/`.

**Interfaces consumed:** Contract C1 (env vars), C2 (`/health`), C6 (launch/poll/kill).

### Task C1 — Scaffold
- [ ] `desktop/package.json`:
```json
{
  "name": "studyos-desktop",
  "version": "1.0.0",
  "description": "StudyOS desktop app for macOS",
  "main": "main.js",
  "scripts": {
    "start": "electron .",
    "prepare-resources": "node scripts/prepare-resources.mjs",
    "dist": "npm run prepare-resources && electron-builder --mac"
  },
  "devDependencies": {
    "electron": "^31.0.0",
    "electron-builder": "^24.13.3"
  }
}
```
- [ ] `desktop/.gitignore` with `node_modules/`, `dist/`, `resources/`.

### Task C2 — main.js (dev + packaged)
- [ ] `app.setName('StudyOS')` before `app.whenReady()`.
- [ ] Single-instance lock (`app.requestSingleInstanceLock()`), quit second instance.
- [ ] Resolve paths for **both** dev and packaged:
  - Backend entry: packaged → `path.join(process.resourcesPath, 'backend', 'src', 'index.js')`; dev → `path.join(__dirname, '..', 'backend', 'src', 'index.js')`.
  - Frontend dist: packaged → `path.join(process.resourcesPath, 'frontend-dist')`; dev → `path.join(__dirname, '..', 'frontend', 'dist')`.
  - Use `app.isPackaged` to switch.
- [ ] Pick a free port (bind a `net.createServer` to port 0, read `.address().port`, close, reuse).
- [ ] `utilityProcess.fork(backendEntry, [], { env: { ...process.env, PORT, DATA_DIR: app.getPath('userData'), FRONTEND_DIST: frontendDist, NODE_ENV: 'production' }, stdio: 'pipe' })`. Pipe child stdout/stderr to the main console for debugging.
- [ ] Poll `http://127.0.0.1:${PORT}/health` with `net`/`http` (no extra deps) every 250 ms up to ~20 s; then create the `BrowserWindow` and `loadURL('http://127.0.0.1:'+PORT+'/')`. If it never comes up, show an error dialog.
- [ ] Standard mac lifecycle: recreate window on `activate`; `window-all-closed` → quit unless darwin (keep simple: quitting on close is acceptable, but follow the standard template). On `before-quit`, `backendProcess.kill()`.

### Task C3 — preload.js
- [ ] Minimal, safe: `contextBridge.exposeInMainWorld('studyos', { version: process.versions })` or similar. No Node exposed to the renderer.

### Task C4 — Packaging config + resource staging
- [ ] `scripts/prepare-resources.mjs` (Node, ESM): 
  1. `rm -rf desktop/resources` then recreate.
  2. Build the frontend for same-origin: run `npm run build` in `../frontend` with `VITE_API_BASE=''` in the env; copy `../frontend/dist` → `desktop/resources/frontend-dist`.
  3. Stage the backend: copy `../backend` → `desktop/resources/backend` **excluding** `node_modules`, `__tests__`, `data`; then `npm ci --omit=dev` (or `npm install --omit=dev`) inside `desktop/resources/backend` so it has production deps only. (All backend deps are pure-JS — no native rebuilds.)
- [ ] electron-builder config (in `package.json` `build` or `electron-builder.yml`):
```yaml
appId: com.studyos.desktop
productName: StudyOS
directories:
  output: dist
files:
  - main.js
  - preload.js
  - package.json
extraResources:
  - from: resources/backend
    to: backend
  - from: resources/frontend-dist
    to: frontend-dist
mac:
  target: dmg
  category: public.app-category.education
```
- [ ] Note in `desktop/README-notes` (or a comment) that unsigned builds require right-click→Open on first launch (no code signing in scope).

### Task C5 — Smoke instructions (for the integrator)
- [ ] Document exact commands: `cd desktop && npm install && npm start` (dev run), and `npm run dist` (package). The integrator runs these to verify.

---

## Integration & Verification (integrator / orchestrator — after A, B, C land)

1. Root `.gitignore`: add `desktop/node_modules/`, `desktop/dist/`, `desktop/resources/`.
2. Install: `desktop && npm install`; ensure `backend` and `frontend` deps installed.
3. **Dev smoke:** `cd desktop && npm start`. Verify in the piped logs: backend forks, `/health` returns 200, window loads `http://127.0.0.1:<port>/`, the React app renders. Confirm data writes go to `~/Library/Application Support/StudyOS/` (not `backend/data`). Open Settings, save a dummy key, confirm `settings.json` appears in userData and the nudge banner clears.
4. **Packaged build:** `cd desktop && npm run dist`. Open the produced `.app`/`.dmg`; confirm it launches with no terminal and the same flow works.
5. Update root `README.md` with a "Desktop app" section (build + run).
6. Commit each workstream's changes with clear messages; open nothing external without asking.

## Known risks / watch-items
- **utilityProcess resource paths** in the packaged app are the most likely breakage — verify `process.resourcesPath` resolution and that `resources/backend/node_modules` shipped.
- **multer upload dir** must be writable (memory or `os.tmpdir()`), not the read-only bundle.
- **pdf-parse** must be required as a dependency (it is) — not as a main module.
- **Bundle size:** v1 ships production backend deps; all are pure-JS so no signing/native concerns beyond the standard unsigned-app Gatekeeper prompt.
- **API key at rest** is plaintext in userData `settings.json` — acceptable for a local single-user tool; note it, don't over-engineer.
