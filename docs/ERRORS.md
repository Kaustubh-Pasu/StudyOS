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
there is nothing to send to Gemini.
**Fix:** Use a text-based PDF, or switch to the "Paste text" mode in the Add-a-
Course screen. `backend/src/routes/upload.js` guards this by checking
`syllabusText.trim()` before calling Gemini.

### Gemini wraps its JSON answer in markdown fences
**Symptom:** Parsing the model response would throw `JSON.parse` errors.
**Cause:** The model sometimes returns ```` ```json … ``` ```` even when told to
return raw JSON.
**Fix:** Already handled in `backend/src/services/gemini.js` `extractJSON()`,
which trims, strips code fences, and finally regex-extracts the outermost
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

### Gemini calls fail with an auth/API error
**Symptom:** `POST /upload` or `POST /chat` returns 500; backend logs show a
Google API auth error.
**Cause:** `GEMINI_API_KEY` is missing or invalid.
**Fix:** Put a valid key in `.env` (root, used by Docker Compose) or
`backend/.env` (local dev). Copy `.env.example` as a starting point. Never commit
`.env` — it's gitignored.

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
