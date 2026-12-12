# ERRORS.md — StudyOS

Common failure modes and how the code handles (or how you fix) them. Check here
before debugging from scratch. Add new entries as you build.

Format:
```
### [short description]
**Symptom:** what you see
**Cause:** what's actually wrong
**Fix:** what to do (and where the code handles it)
```

---

## Known issues and fixes

### Scanned / image-only PDF parses as empty
**Symptom:** Upload a PDF and get `400 "Syllabus appears to be empty."`
**Cause:** The PDF is image-based (scanned), so `pdf-parse` extracts no text —
there is nothing to send to the AI model.
**Fix:** Use a text-based PDF, or switch to the "Paste text" mode in the Add-a-
Course screen. `backend/src/routes/upload.js` guards this by checking
`syllabusText.trim()` before calling the model.

### The model wraps its JSON answer in markdown fences or reasoning
**Symptom:** Parsing the model response would throw `JSON.parse` errors.
**Cause:** The model sometimes returns ```` ```json … ``` ```` even when told to
return raw JSON. Some local models also write `<think>` reasoning first.
**Fix:** Already handled in `backend/src/services/ai.js` `extractJSON()`,
which removes reasoning, strips code fences, and finally regex-extracts the outermost
`{ … }`. If the first attempt still fails validation, `parseSyllabus` retries
once with a stricter prompt.

### `GET /schedule` returns 404
**Symptom:** The schedule endpoint 404s and the UI shows no plan.
**Cause:** Nothing is planned or finished yet. This is expected before setup is
completed.
**Fix:** Complete the setup chat and click **Generate Schedule** (calls
`POST /schedule/generate`). `App.jsx` treats the 404 as "no schedule yet," not an
error.

### CORS error on API calls in development
**Symptom:** Browser console: `Access to fetch … blocked by CORS policy`.
**Cause:** The frontend origin isn't in the backend's allow-list. By default the
backend allows `http://localhost:5173` (Vite dev) and `http://localhost:3000`
(Docker/nginx).
**Fix:** If you serve the frontend from a different origin, set `FRONTEND_URL` in
the backend environment. See `ALLOWED_ORIGINS` in `backend/src/index.js`.

### An AI provider error appears in the app
Provider problems are raised as `ProviderError` (`services/providers/errors.js`)
and shown to the user. The wording lives in `services/providers/http.js`.

| Message | Cause and fix |
|---|---|
| `… rejected the API key` | Wrong or expired key. Enter a new one in Settings. |
| `Can't reach …` | The local server isn't running, or the URL is wrong. In Docker, use `host.docker.internal` instead of `localhost`. |
| `… rate limit or quota was reached` | Too many requests, or the account has no credit. The message includes the provider's reason when it gives one. |
| `… took too long to answer` | No reply for 30 minutes. Use a shorter text or a smaller model. |
| `… couldn't find the model` | Pick a model with **Load models**. For Ollama, pull it first. |
| `This text is too long for the local model` | The syllabus doesn't fit the model's context (32,768 tokens at most). Shorten it or use a hosted provider. |
| `… answer was cut off` | The model reached its output limit. Use a shorter text or another model. |
| `… didn't answer in the expected format` | The model returned unusable JSON twice. Use a more capable model. |

### Port already in use
**Symptom:** `EADDRINUSE` (backend 3001) or Vite can't bind 5173.
**Cause:** Another process holds the port.
**Fix:** Stop the other process, or set `PORT` for the backend / use Vite's
`--port` flag for the frontend.

### Data disappeared after `docker compose down`
**Symptom:** Courses/schedule are gone after restarting the stack.
**Cause:** `docker compose down -v` (or removing the `backend_data` volume) wipes
the database, `studyos.db`.
**Fix:** Use plain `docker compose down` to keep the volume. Data lives in the
`backend_data` named volume (mounted at `/app/data`); back it up if it matters
(the README has the command).

### `StudyOS cannot start: Could not read …` or `Could not parse …`
**Symptom:** The backend exits at startup naming `preferences.json`,
`schedule.json` or a file under `courses/`. In Docker the `backend` container
stops with exit code 1 and the same message is in `docker compose logs backend`.
**Cause:** On first start StudyOS imports the JSON files older versions left in
the data folder. One of them is damaged or has unusable values. The import is
all or nothing: the database is left empty, the import runs again on the next
start, and nothing was lost.
**Fix:** Repair or remove the named file and start again. The import never
changes the old files. See "Importing the old JSON files" in `docs/DATABASE.md`.

With Docker, the files are in the `backend_data` volume and the container won't
stay up long enough to edit them. Open a shell in a one-off container that
mounts the same volume, fix or move the named file under `/app/data`, then
start the stack again:

```bash
docker compose run --rm --no-deps --entrypoint sh backend
# inside: mv /app/data/preferences.json /app/data/preferences.json.bak
docker compose up
```

### `This database was created by a newer version of StudyOS`
**Symptom:** The backend exits at startup with that message.
**Cause:** `studyos.db`'s schema version (`PRAGMA user_version`) is higher than
this copy of StudyOS knows, for example after switching back to an older checkout.
**Fix:** Update StudyOS. The database isn't modified.

### `No such built-in module: node:sqlite`
**Symptom:** The backend or its tests fail to load `node:sqlite`.
**Cause:** StudyOS needs Node 24 or newer. The desktop app's Electron 31 is
older too, so desktop builds fail the same way until Electron is upgraded.
**Fix:** Install Node 24+ (`node -v`), or use Docker.

### The plan starts on the wrong day
**Symptom:** After an evening reschedule, the plan starts tomorrow, or a day early.
**Cause:** The request had no `today`, so the server used its own local date (UTC
in Docker).
**Fix:** The browser sends its date on every request that needs it; see "Today's
date" in `docs/API.md`. Check API clients you've written yourself.

### The dashboard says work won't fit before an assessment
**Symptom:** A banner such as "12 concepts won't fit before your CS 101 exam".
**Cause:** The unfinished concepts for that module need more time than the daily
hours leave before the date, or days were missed.
**Fix:** Follow the banner's advice: reschedule, raise the daily hours to the
number shown, or, when it says adding hours alone won't help, add study days or
focus on the most important concepts. See `GET /schedule/warnings` in
`docs/API.md`.

<!-- Add new entries below this line as you build -->
