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
**Cause:** No schedule has been generated yet (`schedule.json` doesn't exist).
This is expected before setup is completed.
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
the persisted JSON files.
**Fix:** Use plain `docker compose down` to keep the volume. Data lives in the
`backend_data` named volume (mounted at `/app/data`); back it up if it matters.

<!-- Add new entries below this line as you build -->
