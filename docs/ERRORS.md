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
**Symptom:** `This PDF has no readable text. Add photos or screenshots of its pages instead.`
**Cause:** The PDF is image-based (scanned), so `pdf-parse` extracts no text —
there is nothing to send to the AI model.
**Fix:** Take screenshots of its pages and choose **Add photos**, use a text-based PDF, or choose
**Paste text**. The check is in
`backend/src/lib/uploads.js`, before the model is called.

### A file can't be added
Nothing is changed when a file is refused. The checks are in `backend/src/lib/uploads.js`.

| Message | Cause and fix |
|---|---|
| `This PDF couldn't be read.` (400) | It is damaged, has a password, or is another kind of file, such as a renamed Word document. Save it as a PDF again, or paste the text. |
| `This file is too big.` (413) | The limit is 20 MB. Split the file, or paste the part you need. |
| `… isn't a PNG, JPEG or WebP image, or it is damaged.` (400) | Shown to callers of the API. The app converts photos to JPEG before it sends them. |
| `Add up to 8 photos at a time.` (400) | Add the rest to the course afterwards, with **Add files**. |
| `These photos are too big together.` (413) | The limit is 12 MB. Add fewer at a time. |
| `This text is too long.` (413) | The limit for pasted text is 1 MB. |
| `This course is too big to add files to.` (413) | The course's own names and dates are over 1 MB. |

### `bad XRef entry` or `Illegal character` from `pdf-parse`
**Symptom:** A small PDF that opens elsewhere can't be read, depending on what was read before.
**Cause:** `pdf-parse` reads all the memory behind a Node `Buffer`, and Node keeps small
Buffers together in shared memory.
**Fix:** Give it a plain `Uint8Array`, as `readPdf` in `backend/src/lib/uploads.js` does.

### A photo can't be added or read
| Message | Cause and fix |
|---|---|
| `… couldn't be converted. Export it as a JPEG and add that instead.` | The HEIC file is damaged, or a kind the converter doesn't know. |
| `… couldn't be opened. Add a JPEG, PNG, WebP or HEIC photo.` | It isn't an image, or it is damaged. |
| `… can't read images. …` | The chosen model only reads text. Choose another in Settings. |
| `StudyOS couldn't confirm that this model can read images. …` | The model didn't read back the number StudyOS added as a check (`services/imageCheck.js`). Try another model. |
| `None of these photos could be read. …` | Take sharper ones, in good light and from straight above. |

### A date from a file is offered for the wrong assessment
**Symptom:** The review offers the day of a quiz for the final, or lists "Quiz 4" beside another
assessment.
**Cause:** The model matched two different assessments. The review shows the file's own name, and
a date of another type isn't ticked.
**Fix:** Leave it unticked, or keep your date. Add the assessment with **+ Add a date**.

### `Read the file or close the panel first.`
**Symptom:** Save is disabled in the course editor.
**Cause:** The **Add files** panel holds a file or text that hasn't been read, which a save would
leave out.
**Fix:** Choose **Read**, or **Close** to drop it.

### A topic from a file isn't suggested
**Symptom:** A new topic is under "Matched under another name" in the review.
**Cause:** The model matched it to another topic. Smaller models do this more often, mostly with
a specific topic and the broader one it belongs to.
**Fix:** Type the topic in after closing the panel.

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
the backend environment. See `allowedOrigins` in `backend/src/lib/ownPagesOnly.js`.

### `This request came from a page that is not part of StudyOS. …`
**Symptom:** StudyOS opens, but saving, uploading or chatting fails with that message
(a `403`). If the frontend and backend have different addresses, screens show
`Can't reach StudyOS. …` instead, because the browser hides the message.
**Cause:** The page's address isn't one StudyOS knows, so the request is treated as
coming from another website (see `docs/DECISIONS.md`). This also happens behind a
proxy that replaces the `Host` header.
**Fix:** Set `FRONTEND_URL` to the address in the browser's address bar, without a path
or a slash at the end.

### `Open StudyOS at localhost or 127.0.0.1. …`
**Symptom:** The backend answers `403` with that message. In the app, screens show
`Can't reach StudyOS. …` or "Failed to fetch" instead, because the browser hides the message.
**Cause:** StudyOS was opened by a name or address it doesn't know, such as
`192.168.…` or a server's name. There is no login, so by default it only answers
`localhost`, `127.0.0.1` and `[::1]`. This protects against other websites reaching
it (see `docs/DECISIONS.md`).
**Fix:** Open `http://localhost:3000` (Docker) or `http://localhost:5173` (dev). On
your own server, add the exact name to `ALLOWED_HOSTS` and follow "Using your own
server" in the README; `ALLOWED_HOSTS` alone is not enough. If it worked before an
update, this setting is what is missing. The check is in
`backend/src/lib/localOnly.js`.

### An AI provider error appears in the app
Provider problems are raised as `ProviderError` (`services/providers/errors.js`)
and shown to the user. The wording lives in `services/providers/http.js`.

| Message | Cause and fix |
|---|---|
| `Choose an AI provider in Settings.` | None has been chosen yet. |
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
`backend_data` named volume (mounted at `/app/data`). Export a copy from
**Settings → Your data** if it matters.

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
**Cause:** StudyOS needs Node 24 or newer.
**Fix:** Install Node 24+ (`node -v`), or use Docker.

### The plan starts on the wrong day
**Symptom:** After an evening reschedule, the plan starts tomorrow, or a day early.
**Cause:** The request had no `today`, so the server used its own local date (UTC
in Docker).
**Fix:** The browser sends its date on every request that needs it; see "Today's
date" in `docs/API.md`. Check API clients you've written yourself.

### The dashboard says work won't fit before an assessment
**Symptom:** A banner such as "12 topics won't fit before your CS 101 exam".
**Cause:** The unfinished topics for that module need more time than the daily
hours leave before the date, or days were missed.
**Fix:** Follow the banner's advice: reschedule, raise the daily hours to the
number shown, or, when it says adding hours alone won't help, add study days or
focus on the most important topics. See `GET /schedule/warnings` in
`docs/API.md`.

### `Can't reach StudyOS. Check that it is running, then try again.`
**Symptom:** This message appears after an action, such as saving a course. Screens that
don't use the helpers in `frontend/src/lib/api.js` show "Failed to fetch" instead.
**Cause:** The browser got no readable answer from the backend. It is stopped, still
starting, on another address, or refused the address StudyOS was opened at (see above).
**Fix:** Start the backend (`npm run dev`, or `docker compose up`) and try again. Unsaved
edits stay on the editor screen, so don't reload the page.

### A course won't save
Nothing is changed when a save is refused. The rules are in
`backend/src/services/outline.js`.

| Message | Cause and fix |
|---|---|
| `This course was changed somewhere else.` (409) | It was saved in another tab after this one opened it. Choose **Load the latest version**, then make the changes again. |
| `"…" was finished after you opened this page.` (409) | A topic being removed was finished in another tab. Load the latest version and decide again. |
| `This course is too big to save.` (413) | The course is over 1 MB. Split it into two courses. |
| `"…" is missing from this save.` | An API client left out a topic without listing it in `removedConcepts`. See `PUT /courses/:id/outline` in `docs/API.md`. |

### A module's topics are planned last
**Symptom:** The editor says "No upcoming date covers this module".
**Cause:** Only real dates after today count. The module has none, or only "TBD" or past dates.
**Fix:** Set the date, or add the module to a date that covers it, such as the final.

### A file won't import
Nothing is changed when a file is refused. The checks are in
`backend/src/services/backupFile.js`.

| Message | Cause and fix |
|---|---|
| `This isn't a StudyOS export.` | Another kind of file was chosen. Pick the `studyos-YYYY-MM-DD.json` file that Export saved. A copy of `studyos.db` can't be imported here. |
| `This file was exported by a newer version of StudyOS` | Update StudyOS, then import it again. |
| `"…" in this file can't be used: …` | The named course has a damaged or hand-edited value. Fix it or export again. |
| `This file is too big. The limit is 10 MB.` | Pick a smaller file. Remove courses you no longer need and export again. |

### A course in the file says "Already here"
**Symptom:** The course can't be selected when adding courses from a file.
**Cause:** A course with the same ID is already stored, and adding never changes it.
**Fix:** To use the file's version, delete your course in Courses, then add it from
the file. This also deletes your progress in that course.

### An AI key still works after "Delete everything"
**Symptom:** The provider is still ready after deleting.
**Cause:** The key is set in `.env` or the environment, not saved by StudyOS.
**Fix:** Remove it there and restart the backend. In Docker, run
`docker compose up -d` again so the container gets the new values.

### A reminder didn't arrive
**Symptom:** No notification at the chosen time.
**Cause:** StudyOS was closed: reminders only arrive while it is open in a tab, or installed and
running. Or notifications are blocked for the site or in the system's settings. A reminder is sent
at most once a day, and the evening one only when work is left.
**Fix:** Keep StudyOS open and use **Send test notification** in Settings. A reminder missed while
StudyOS was closed is sent when it is opened later the same day.

### A calendar can't subscribe to the feed
**Symptom:** Google Calendar, or a calendar on a phone, says that the address can't be reached.
**Cause:** The address is on `localhost`, which only this computer can reach.
**Fix:** Use **Download .ics** in Settings and import the file there. It is a copy, so download it
again after the plan changes. A calendar app on this computer can subscribe while StudyOS runs.

### A topic that was moved is back on another day
**Symptom:** A topic moved to the next day is somewhere else.
**Cause:** The plan was built again, by a replan, a course edit, new study hours, or a course that
was added or deleted. A rebuild places every unfinished topic and doesn't remember moves.
**Fix:** Move it again. See `docs/DECISIONS.md`.

### `… not saved yet.` above the focus timer
**Symptom:** A timer was stopped, but its time isn't in Progress.
**Cause:** The backend couldn't be reached. The time is kept in the browser.
**Fix:** Start the backend and choose **Try again**. StudyOS also tries again when it is reloaded.
Time under a minute is never saved.

### `This topic is no longer in your plan. You can still save the time.`
**Symptom:** **Finish topic** fails in the focus timer.
**Cause:** The topic was deleted, or has never been planned.
**Fix:** Choose **Stop and save**. The time counts for the course if the topic is gone.

### Notes say "Not saved"
**Cause:** The backend couldn't be reached, or the notes are over 50,000 characters. The text is
also kept in this browser until it is saved.
**Fix:** Choose **Save again**, or shorten them. If the notes were changed elsewhere meanwhile, both
texts are kept, one below the other.

### `Your latest notes could not be saved, so nothing was sent. Try again.`
**Symptom:** A guide or suggested cards fail on the topic page.
**Cause:** The AI reads the stored notes, and the latest ones aren't stored. Sending the old ones
could include something the student has just removed.
**Fix:** Save the notes first (see above).

### A recall card isn't in Recall
**Symptom:** A new question doesn't come up.
**Cause:** Cards are only asked once their topic is finished. The topic's own card is first due the
day after that.
**Fix:** Finish the topic. Reopening it hides its cards again and keeps their schedule.

### The installed app opens, but shows `Can't reach StudyOS. …`
**Cause:** The browser keeps the page, but the data comes from the backend, which isn't running.
**Fix:** Start StudyOS (`docker compose up -d`).

<!-- Add new entries below this line as you build -->
