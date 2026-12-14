# Several files and editing (Phase 4) — Design

**Date:** 2026-12-13
**Status:** Approved by the user on 2026-12-13, with automatic HEIC conversion added at approval
**Corrected:** 2026-12-13, while planning the files PR against the merged editor. The user's decisions are unchanged; see [Corrections](#corrections-made-while-planning-the-files-pr)

Items marked **(call)** are the author's or the coordinating session's proposals.

| Decision | Basis |
|---|---|
| One course editor; files only suggest changes (approach A) | Chosen by the user |
| Images are accepted, as well as PDF and pasted text | Required by the user |
| iPhone HEIC photos are converted to JPEG automatically, in every supported browser | Required by the user |
| When dates differ, the student's date is selected | Default shown to the user, no objection |
| Saving an edit updates the plan straight away | Default shown to the user, no objection |
| Finished topics can be removed, after a confirmation that names them | Default shown to the user, no objection |
| Only file names are kept | Default shown to the user, no objection |

---

## Intent

The AI reads a syllabus once, and the student is stuck with most of what it
found. A wrong exam date can't be fixed in the app, although the whole plan
depends on it. Material that arrives later, such as slides or a revised
syllabus, can't be added.

**Goals**

- Add more files to a course, before or after its first plan.
- Read photos and screenshots, as well as PDFs and pasted text.
- Correct topics, modules, difficulty and dates at any time.
- Never lose finished work without the student agreeing to it.

**Non-goals**

- Word and PowerPoint files. The user didn't ask for them.
- Scanned PDFs (see [Images](#images)).
- Storing the files, or reading them again later.
- Removing a file together with the topics it added.
- Merging two existing topics into one. The student can remove one of them.
- Undo after saving, or an edit history.
- Splitting files that are too long for the chosen model.
- Editing through the chatbot, or moving planned days by hand.

**Anti-goals**

- Topics invented for an image the model never saw.
- A second file that silently changes or removes something.
- A saved correction that the plan ignores.
- An old export that stops importing.

---

## How it works today

"Checked" means it was run against a scratch copy with a throwaway `DATA_DIR`.
The existing 468 backend tests pass there.

| Area | Today | Where |
|---|---|---|
| Upload | One PDF or pasted text. The course is stored before it is reviewed | `backend/src/routes/upload.js:63-94` |
| Extra material | Fills only modules with no concepts, matched by exact name | `upload.js:29-35`, `127-183` |
| Review | Concepts can be renamed, removed and reordered. Module names, difficulty and dates are read-only | `frontend/src/components/ConceptReview.jsx:71-91` |
| After setup | No way back to the review screen. A course card only offers Delete | `frontend/src/components/CoursesView.jsx:140-186` |
| Saving | Rows are matched by ID. Missing concepts are deleted, and their progress cascades | `backend/src/db/courses.js:81-114`, `db/index.js:23-26` |
| Dates | Stored as free text, per module, without a permanent ID. Replaced on every save | `db/courses.js:165-176` |
| Scheduling | Each module aims for its next real date. Other text is ignored | `backend/src/services/scheduler.js:44-49`, `78-82` |
| Replanning | Done after a course is added or deleted, or on request. **Not** after a review is saved | `services/planner.js:38-62`, `94-100`; `upload.js:115-120` |
| Export | Version 1. Course → modules → assessments and concepts, without module or concept IDs. Unknown fields are ignored on import | `services/backupFile.js:12`, `58-160`; `db/backup.js:25-42` |

All the facts handed over were correct. These extra findings shape the design:

1. **Progress is easy to lose (checked).** Confirming with `modules: []` returns
   200 and deletes every topic and all finished work. So does sending the topics
   without their IDs.
2. **An old tab overwrites a newer one (checked).** A topic added in one tab is
   deleted when a second tab saves the list it loaded earlier.
3. **Edits leave the plan out of date (checked).** After moving an exam and adding
   a topic, the plan was unchanged. The new topic had no day, so it can't be seen
   in the schedule or marked finished (`db/plan.js:48-56`).
4. **Reading the new table breaks upgrades from the old JSON files (checked).**
   `importJson()` runs inside schema version 1 (`db/index.js:86`) but uses the
   current `createCourse`. With a version 2 table added and read there, 11 of 16
   import tests failed with `no such table`.
5. **Progress is counted by name** (`frontend/src/lib/dashboard.js:68-79`). Two
   topics with the same name count once, so a course can never reach 100%. More
   files make repeated names likelier.
6. **One exam can be several rows**, one per module it covers
   (`frontend/src/lib/warnings.js:37-47`). Fixing one row would leave the others
   wrong.
7. **An abandoned review is a dead end.** The unreviewed course stays, can't be
   reopened for review, and is included in the next replan (checked).
8. **A module without a date gets no deadline and no warning (checked).** Its topics are
   planned last (`scheduler.js:84-88`) and are never reported as missed (`217-226`). In
   a test, a new module's topics landed on and after the day of the final.
9. **Dates live inside modules**, so removing a module deletes an exam only it covered,
   and a date with no module can't be stored.
10. `brd.md` already promises that students can override difficulty. They can't.

---

## Approaches

| | Approach | For | Against |
|---|---|---|---|
| **A (chosen by the user)** | **One editor, saved as a whole.** Review, later edits and new files all use the same screen. A file only adds suggestions to the unsaved draft | Nothing changes until Save. One place for safety checks, one transaction, one replan. Reuses the ID matching | The save route must guard against old tabs and missing topics |
| B | **Small instant edits.** One route per rename, date or delete. A new file is merged at once and checked afterwards | Simple requests; no draft to lose | The plan changes after every edit. A bad file has already changed the course. Many more routes |
| C | **Keep all files and read them again together** each time one is added | The AI sees everything, so fewer duplicates | Everything gets new IDs, so progress must be matched by guessing. Corrections are overwritten. Stores private files and costs more each time |

**A** is the only one where the student sees a change before it happens. C works
against the main goal.

### Matching a new file to existing topics

| | Approach | Trade-off |
|---|---|---|
| 1 | Compare names in code | Predictable, but "Big-O" and "Asymptotic analysis" become duplicates |
| **2 (call)** | Give the AI the current draft with short labels (`M2`, `T14`, `D1`). It returns a label or "new" for each item. Code checks the labels, then also compares names | Finds reworded topics. Weaker local models will miss some, so the review matters |

The AI can only suggest additions and dates. It has no way to express a removal or
a rename, so it can't cause one.

---

## What the student sees

### Courses

```
● CS 2114 — Data Structures                              [Edit] [Delete]
  6 modules · 41 concepts · 3 assessments
  ██████░░░░░░  18 / 41 concepts

● MATH 1225                                   [Finish review] [Delete]
  Not reviewed yet
```

### The editor

```
Course name [CS 2114 — Data Structures         ]      [Add files]
Files: syllabus.pdf · Dec 1     week5-slides.pdf · not saved yet

DATES
  [Midterm ▾] [2027-02-10] [Covers weeks 1–5     ] Modules: 1, 2, 3 [Edit] [×]
  [Final   ▾] [          ] [                     ] Modules: all     [Edit] [×]
      No date yet. The syllabus says "TBD".
  [Quiz    ▾] [2025-10-02] [Quiz 1               ] Modules: 1       [Edit] [×]
      This date has passed. Is the year right?
  [+ Add a date]

MODULE 1  [Recursion            ]                       [↑] [↓] [Remove]
  ✓ [Base cases                ] Difficulty [2▾] [Move to ▾] [↑] [↓] [×]
    [Call stack                ] Difficulty [3▾] [Move to ▾] [↑] [↓] [×]
  + [Memoization               ] Difficulty [4▾]  from week5-slides.pdf  [×]
  [+ Add a topic]
[+ Add a module]

                                   [Cancel]  [Save and update plan]
```

- `✓` marks finished topics. A removed row stays visible, crossed out, with **Undo**
  until Save.
- An empty module says "No topics yet. Add a file, or type them in."
- **Unsaved changes:** every screen change in `App.jsx` goes through one check, which
  shows a panel in the page. `beforeunload` is used only for closing or reloading the tab.

#### Dates and modules

- **Grouping.** Rows with the same type, date and description in different modules are
  shown once, as D1, D2 and so on, with the modules they cover. Two identical rows in
  one module stay separate: the first copies in each module are grouped, then the second.
- **Every date needs a module.** Save is blocked until it has one. If removing a module
  leaves a date with none, the editor asks: choose another module, or remove the date.
- **A new module**, typed or from a file, joins every date that covers all existing
  modules. This shows in the draft and can be changed. If no upcoming
  real date covers a module (none at all, only "TBD", or only past ones), it says "No
  upcoming date covers this module, so its topics are planned last."
- **Setting a date on an undated group** that covers several modules asks which ones it
  applies to. The others keep an undated row, because three undated quizzes may be three
  different quizzes. The same question appears when a file suggests the date.
- **Unticking a suggested module** also unticks its topics and drops it from suggested
  dates. A suggested date left with no module asks for one.

### After adding a file

```
week5-slides.pdf
  9 topics are already in your course. Nothing changes for them.   [Show]
      "Big-O" → Asymptotic analysis
  [x] 4 new topics                                        [Show]
  [ ] "Review" is also in Module 2. Add it here too?
  Midterm:   (•) Keep Feb 10     ( ) Use Feb 17 from this file
  Final:     [x] Set the date to May 8 (you have no date yet)
                                                [Discard]  [Add to draft]
```

### Saving removals

```
Save these changes?
  2 finished topics will be deleted, along with their progress:
  Base cases, Merge sort. This can't be undone.
  1 date will be removed: Quiz 2, Mar 3.
                                  [Go back]  [Delete them and save]
```

---

## What a second file does

Nothing is stored until the student presses Save.

| Existing item | Rule |
|---|---|
| Topic also in the file | Yours stays as it is: name, difficulty, place and progress |
| Topic missing from the file | Stays. A file never removes anything |
| New topic | Added at the end of its module, unfinished |
| New module | Added at the end, with its topics. Joins the dates that cover every module. Not suggested if it has no new topics |
| Same name in the matched module | Treated as the same topic |
| Same name in another module | Suggested but unticked. "Review" can be a different topic in each |
| Same assessment and date | Ignored. Listed as matched if the file names it differently |
| Same assessment, different date | Both are shown. Yours is selected |
| Assessment without a real date | The file's date is suggested and ticked, after asking which modules it covers. Not ticked if the file gives another type. Several dates can fill one undated group if their modules don't overlap; the rest are new |
| Same type and day, different description | Suggested but unticked. Two assignments can be due on one day |
| New assessment | Added, linked to the modules the AI matched. With no match, the student chooses |
| Finished work | Never changed. The course percentage falls, because there is more to do |
| The same file again | Usually nothing is suggested. The AI can still suggest topics, including ones the student deleted |

**One document at a time (call):** choose, read, review, add to the draft, then choose
the next. A document is one PDF, pasted text, or a set of images. The editor is locked
while a document is read and while its suggestions are open, so a suggestion can't refer to
something that has changed. Reading has a Stop button. Both states count as unsaved changes. If
reading fails or is stopped, the draft is untouched.

The first upload is one document too. Its review screen has the same **Add files**
button. It opens straight after the upload, and names any modules without topics, in place of
the old screen for them.

---

## Images

Images work for the first upload and for added files **(call)**.

```
Add files
  [IMG_2041.jpg  ↑ ↓ ×]  [IMG_2042.jpg  ↑ ↓ ×]   read together, in this order
  Photos are sent to Google Gemini to be read. StudyOS keeps only their names.
  PNG, JPEG, WebP or iPhone photos (HEIC).
                                                                     [Read]
```

### How each provider takes them

Checked in the providers' public documentation on 2026-12-13. No provider was called.

| Provider | Image format in the request | Can we ask whether the model reads images? |
|---|---|---|
| Gemini | `inlineData` part; 20 MB for the whole request | No. The model list doesn't say |
| OpenAI | `image_url` part holding a data URL | No. The model list doesn't say |
| Anthropic | `image` block, base64 | Yes: `capabilities.image_input` |
| Mistral | `image_url` part; 8 images per request, 10 MB each | Yes: `capabilities.vision` |
| Ollama | `images` list on the message, base64 | Yes: `capabilities` from `/api/show`, which we already call |
| LM Studio | `image_url` part | Yes: `capabilities.vision` from `/api/v1/models` |
| OpenAI-compatible | `image_url` part | No standard way |

### Changes to the provider layer

- A user message can carry `images: [{ mimeType, data }]` beside its text. Each adapter
  converts that to its own format. `messages.js:3-8` copies only `role` and `content`
  today, so it would drop images without a word.
- The Anthropic, Mistral, Ollama and LM Studio providers get an image-support lookup.
  LM Studio's is at `/api/v1/models` on the server's root, while its saved URL ends in
  `/v1`. The saved model name is compared with each entry's `key`, `selected_variant`,
  `variants` and `loaded_instances[].id`. This mapping is unverified; test it on a real
  install in the images PR.
- Ollama's context size is worked out from the text alone (`ollama.js:13-25`). It must
  also count images, estimated from their size: `⌈width / 28⌉ × ⌈height / 28⌉` tokens, so
  about 3,900 for a 2,000 × 1,500 photo, and at least 1,024 each, because Ollama gives
  some models that minimum **(call)**. A set that doesn't fit is refused.
- The retry after an unusable answer must send the images again.

### When the model can't read images

A text-only model might answer from the prompt alone. Ollama's current source doesn't
check for image support in `/api/chat` itself, and older versions may not return an error.

| Provider | What StudyOS does |
|---|---|
| Anthropic, Mistral, Ollama, LM Studio | Looks up the model first. Supported: sends. Not supported: sends nothing and says "llama3.1 can't read images. Choose a model that can in Settings, or paste the text instead." Lookup failed or field missing: sends nothing and says "StudyOS couldn't check whether this model reads images. Try again, update Ollama, or paste the text instead." (with the provider's name) |
| Gemini, OpenAI | Sends. If the API answers 400, for a reason other than a rejected key, shows that reason and adds "This model may not read images. Try another model, or paste the text instead." |
| OpenAI-compatible | Sends with a number check, because any server can be behind it |

**The number check (call).** StudyOS adds one image of its own, showing a number, and asks
for that number without giving it. If it comes back wrong or missing, the answer is
discarded: "StudyOS couldn't confirm that this model can read images. Try another model,
or paste the text instead." It runs after the answer is parsed and outside `validate`, so
a mismatch isn't retried and keeps its own message.

It proves only that this one image was read. It doesn't prove that every photo arrived or
was read correctly, and a weak model that does read images may fail it.

### Unreadable photos

The prompt tells the model to list images it can't read and never to guess. If none can
be read, nothing is created and the message says to take a sharper photo. If some can't,
the review names them. A model can still misread a word or a date, so the review screen
says "Read from a photo. Check the dates."

### Formats and limits

- **PNG, JPEG and WebP.** The browser turns each into a JPEG of at most 2,000 pixels on
  the long side before upload, with a white background behind transparent areas
  **(call)**. This keeps requests small, turns the photo
  upright and removes its hidden location data.
- **HEIC (iPhone photos)** is converted to JPEG automatically in every supported browser,
  with nothing extra for the student to do. See below.
- **8 images per document** (Mistral's limit) and 12 MB in total after conversion
  **(call)**. The server checks the count, size and real file type again.

### Converting HEIC photos

1. **Detect** HEIC by the file's first bytes as well as its name, because a renamed photo
   or a missing file type is common.
2. **Try the browser first.** Safari can open HEIC. Chrome 158 on macOS can't (checked).
3. **Otherwise load a converter**, only when a HEIC photo is chosen. Its file is served by
   StudyOS itself, so it works offline and in Docker.

Conversion happens on the student's computer. A photo is never sent to a conversion
service. The result then goes through the same shrinking step as any other image.

| Library | Latest release | Size (compressed) | Licence | Notes |
|---|---|---|---|---|
| **`heic-to` 1.6.7 (recommended)** | Oct 2026 | 3.2 MB (784 KB) | LGPL-3.0 | Detects HEIC by content and returns a JPEG. Its `heic-to/csp` build doesn't use `eval` |
| `libheif-js` 1.23.7 | Dec 2026 | 2.0 MB (721 KB) | LGPL-3.0 | About twice as fast, but we would write the detection and JPEG steps |
| `heic2any` 0.0.4 | Mar 2023 | 1.4 MB (338 KB) | MIT, but it contains libheif, which is LGPL | Unmaintained. Uses `eval` |

All three converted a test HEIC in Chrome with no network. At 12 megapixels, `heic-to`
took 0.6 s and `libheif-js` 0.3 s on the development Mac. Real iPhone photos still need
testing, including rotated ones.

**Licence.** StudyOS is MIT, and can stay so while using an LGPL library. The converter is
used unmodified and kept in its own file, and the app ships its licence text and a link to
its source. This is our reading, not legal advice.

**Picker.** `accept` lists JPEG first, then PNG, WebP, `.heic` and `.heif`, so Chrome doesn't
grey iPhone photos out. Listing a HEIC type has made Safari convert other images to HEIC
since version 17, which is harmless here because every image is converted to JPEG anyway.

**If a photo can't be converted** (damaged, or an unusual variant): "IMG_2041.heic couldn't
be converted. Export it as a JPEG and add that instead." The other photos stay.

### Scanned PDFs stay out

Their pages would first have to be turned into images. That needs a PDF renderer, such
as `pdfjs-dist` at 38 MB unpacked, plus page limits. Sending the PDF itself isn't an
option for every provider. Today a scanned PDF gives "Syllabus appears to be empty"
(checked: its text comes back blank). In the files PR the message becomes "This PDF has no
readable text. Paste the text instead." The images PR changes it to: "This PDF has no readable
text. Add photos or screenshots of its pages instead."

### Privacy

Adding a file also sends the names and dates in the course, because matching needs them. Settings
and the README say so from the files PR.

Settings and the README say that hosted providers receive *text*
(`AiProviderSettings.jsx:125`, `README.md:118`). Both will mention images. The upload
screen also names the provider, as in the sketch. For Ollama and LM Studio it names the
server address, which may be another computer. Images stay in memory while they are
read and are never written to disk or logged.

---

## Editing after setup

| Edit | Progress | Plan |
|---|---|---|
| Rename the course, a module or a topic | Kept | Not rebuilt |
| Reorder, move or change difficulty | Kept | Rebuilt |
| Add a topic | Others kept | Rebuilt; the topic gets a day |
| Change, add or remove a date | Kept | Rebuilt around the new date |
| Remove an unfinished topic | Others kept | Rebuilt |
| Remove a finished topic | That topic's is deleted, after confirming | Rebuilt |

- The save and the rebuild are one transaction. The rebuild covers all courses from
  the browser's `today`, as it does when a course is deleted, so missed days also
  move forward. The button says "Save and update plan" for this reason.
- The rebuild is skipped only if each module has the same topic IDs in the same order,
  and modules, difficulty and real dates are unchanged. Comparing one flat list of topics
  isn't enough: moving a topic to the next module can keep that order but change its
  deadline.
- Without study days, the edit is saved without a plan and the screen links to setup.
- The result is shown: "Saved. Your plan was updated.", plus the existing warning if
  work no longer fits before an assessment.
- **First review.** The first successful save sets `confirmedAt`. It always rebuilds the
  plan if study days exist, so the course isn't missing if the student leaves before the
  setup chat. The chat follows as today and rebuilds again with the chosen study mode.
  **Finish review** opens the same flow.

### Preventing accidental loss

1. **Every removal is listed.** The save names each topic it removes and whether the
   student saw it as finished. If a stored topic is missing and not listed, or was
   finished since the editor opened, the server refuses and changes nothing. Removed
   dates must be listed in the same way.
2. **Old tabs are refused.** The editor sends back the version it loaded. If the
   course has changed since, the server answers 409. The draft stays on screen, with
   a button to load the latest version.
3. **Finished topics need a second confirmation**, as shown above.
4. **Unknown or repeated IDs are refused.** Today they silently become new topics without
   progress (`db/courses.js:120-125`).
5. The old confirm route, which has none of these checks, is removed.

The version is a hash of the course name, the modules and topics with their IDs, order and
difficulty, and each module's date rows in stored order. It needs no column, and doesn't change when a topic is finished
or the plan is rebuilt.

---

## API

| Route | Change |
|---|---|
| `POST /upload` | Returns the editor's course shape. Files PR: records the file name, and no longer returns `flaggedModules`. Images PR: accepts `images` |
| `GET /courses/:id` | Editor's course shape: adds `courseId` (the setup chat needs it), `version`, `dates`, `finishedIds`, and later `files` |
| `PUT /courses/:id/outline` | **New.** Saves the editor and updates the plan |
| `PATCH /upload/confirm/:courseId` | **Removed** in the editor PR |
| `POST /courses/:id/files/preview` | **New** in the files PR. Returns suggestions. Writes nothing |
| `POST /upload/supplement` | Kept in the editor PR, returning the editor's course shape. **Removed** in the files PR, with its screen |

Stored modules and topics send their `id`; new ones send a `key` made by the editor, such
as `new-1`. Dates sit beside the modules and name the ones they cover. The server copies
each date to its modules, so storage doesn't change.

```json
PUT /courses/cs-2114-abc/outline
{
  "version": "9f2c…", "today": "2026-12-13", "name": "CS 2114",
  "modules": [
    { "id": "m-uuid", "name": "Recursion",
      "concepts": [{ "id": "c-uuid", "name": "Call stack", "difficulty": 3 },
                   { "key": "new-1", "name": "Memoization", "difficulty": 4 }] },
    { "key": "new-2", "name": "Graphs", "concepts": [] }
  ],
  "dates": [{ "id": "D1", "type": "final", "date": "2027-05-08", "description": "",
              "modules": ["m-uuid", "new-2"] }],
  "removedConcepts": [{ "id": "c2-uuid", "finished": true }],
  "removedDates": ["D2"],
  "newFiles": ["week5-slides.pdf"]
}
→ 200 { "course": {}, "plan": "updated", "warnings": {} }
→ 409 { "error": "This course was changed somewhere else. …" }
```

`plan` is `updated`, `unchanged` (nothing that affects it changed) or `needs_setup` (no
study days yet, so the screen links to setup).

The server refuses a date with no module or an unknown one, and a stored date that is
neither in `dates` nor in `removedDates`. `D1` labels come from the server's grouping and
are valid only for that `version`: grouping is deterministic and uses the same date rows,
in stored order, that the version hash covers.

A new date sends a `key` instead of an `id`. When only some modules of an undated group get
the date, they become a new date and D1 keeps the rest. When all do, D1 itself is updated.
Modules dropped from a date that stays don't go in `removedDates`.

```
POST /courses/:id/files/preview      multipart/form-data
  syllabus (PDF) | syllabusText | images (1–8, in order)
  outline   JSON: the draft's modules, concepts and dates. Each has a `key`:
            the stored ID, D1…, or the editor's new-1…
```
```json
→ 200 {
  "fileNames": ["week5-slides.pdf"],
  "matched": [{ "name": "Big-O", "concept": "c4-uuid" }],
  "concepts": [{ "module": "m-uuid", "name": "Memoization", "difficulty": 4, "alsoIn": null }],
  "modules":  [{ "key": "add-1", "name": "Graphs" }],
  "dates": [
    { "kind": "conflict", "key": "D1", "date": "2027-02-17", "type": "midterm", "description": "Midterm exam", "typeDiffers": false },
    { "kind": "fill", "key": "D3", "date": "2027-05-08", "modules": ["m-uuid"], "type": "final", "description": "", "typeDiffers": false },
    { "kind": "new", "type": "quiz", "date": null, "description": "Quiz 4", "modules": ["add-1"], "sameDayAs": null }
  ],
  "matchedDates": [{ "key": "D2", "type": "quiz", "date": null, "description": "Quiz 4" }],
  "unreadableImages": []
}
```

`module` is a draft key or an `add-…` key from the same response, which the editor replaces
with its own. `matched` pairs the file's name for a topic with the draft key it was matched to, and
lists each topic from the file once. `alsoIn` is the key of another module that has a topic with that name, and
`sameDayAs` the key of a date of the same type on the same day. `unreadableImages` comes with the
images PR.

A `conflict` or `fill` carries the file's own type and description. `typeDiffers` is true when both
types are known and differ; such a `fill` starts unticked. `matchedDates` lists the dates that were
matched without a suggestion but are named differently in the file, so a wrong match can be noticed.

`newFiles` is optional. The version hash doesn't cover files, so adding only a file name doesn't
change the version.

- A new or changed date must be a real `YYYY-MM-DD` date or empty. Text already
  stored for the course, such as "TBD", is accepted unchanged, so it never blocks
  saving something else.
- The app-wide JSON limit is 100 KB, about 950 topics. This route gets its own 1 MB
  limit, mounted before the app-wide parser as `/data` is.
- Uploads get a 20 MB limit **(call)**. There is none today.
- Oversized uploads and outlines return 413 with `{ "error": "…" }`. Without this, the
  upload library's limit gives an HTML 500 page (checked).
- A PDF that can't be opened returns 400 with advice. It is a generic 500 today (checked).
- File names are decoded as UTF-8. "Übung 1.pdf" arrives garbled today (checked).

## Schema and export

One new entry in `MIGRATIONS`:

```sql
CREATE TABLE course_files (id INTEGER PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, name TEXT NOT NULL, added_at TEXT NOT NULL) STRICT;
```

- Only the name and the time are kept, not the content. Each image in a set is
  listed. Pasted text is listed as "Pasted text". An added file is listed only if something from it
  was added to the draft. Courses from before this version have an empty list.
- **The JSON import must move.** For a new database, every migration runs first, then
  `importJson()`, all in one transaction. A bad old file still rolls everything
  back. The shipped version 1 SQL isn't edited.
- Older versions of StudyOS refuse a database with the new schema, as designed.
- Each exported course gains `"files": [{ "name": "…", "addedAt": "…" }]`. The export
  text says that file names are included.
- **The format stays version 1.** The field is optional: old exports import with an
  empty list, and older versions of StudyOS ignore it. Raising the number would make
  them refuse the whole file.

## Structure

```
backend/src/
├── db/courses.js             # + course name; later files
├── services/outline.js       # pure: version hash, checks, removals, grouping dates, "replan?"
├── services/courseEditor.js  # loads a course for the editor; saves and replans in one transaction
├── services/suggestions.js   # pure: checks the AI's labels, compares names, finds date conflicts
├── services/ai.js            # + parseAdditionalFile; − parseModuleSupplement
├── services/providers/       # images in each adapter; imageSupport()
├── services/imageCheck.js    # OpenAI-compatible only: the number image and its check
├── lib/uploads.js            # limits and file types, shared by both upload routes
└── routes/courses.js         # + preview, + outline
frontend/src/
├── components/CourseEditor.jsx      # replaces ConceptReview and SupplementUpload
├── components/AddFile.jsx          # choose and read one document
├── components/FileSuggestions.jsx  # choose what to add
├── components/DocumentInput.jsx    # PDF or text; also used for the first upload
├── lib/suggestions.js              # pure: what is ticked, and what it does to the draft
├── lib/images.js                    # convert to JPEG, shrink, spot HEIC
├── lib/outline.js                   # pure: draft edits, new keys, removals
└── lib/dashboard.js                 # count progress by topic ID, not name
```

**Order of work (call):** three pull requests.

1. **Editor.** Fixes wrong dates on its own. The screen for modules without topics stays.
2. **Files**, with PDF and text. Replaces that screen.
3. **Images.** They touch every provider adapter and need their own checks, so a
   separate review is safer. They reuse the upload routes and review from step 2.

Phase 4 isn't finished until the third is merged, because images are required.

---

## Testing

Tests are written first. The AI is always mocked.

**Progress**
- A save that omits an unlisted topic is refused, and the database is unchanged.
  Covers an empty list, missing IDs, and a topic finished after the editor opened.
- Unknown and repeated module or topic IDs are refused, and nothing changes.
- Renaming, moving and changing difficulty keep finished work.
- A save with an old version returns 409.

**Plan**
- Changing a date or adding a topic rebuilds the plan in the same transaction. A
  rename doesn't. If the rebuild fails unexpectedly, the edit isn't saved either.
- Moving the last topic of one module to the start of the next rebuilds the plan, although
  the flat order is the same.
- A first review with study days puts the course in the plan and sets `confirmedAt`.
- No study days: the edit is saved and `plan` is `needs_setup`.

**Files**
- One test for each row of the second-file table.
- Unknown or repeated labels from the AI never change an existing topic.
- Preview writes nothing. A failed or cancelled read leaves the draft as it was.
- Suggestions for `new-…` and `add-…` keys land in the right module.
- Oversized uploads and outlines return 413 as JSON. "Übung 1.pdf" keeps its name.

**Images**
- Each adapter sends two images in order, in its provider's format, and again on retry.
- Lookup providers: supported sends; unsupported, missing field and failed lookup send
  nothing, create no course, and show the right one of the two messages.
- LM Studio: the saved name matches through each of the four fields.
- Gemini and OpenAI: a 400 shows the API's reason and the advice. A rate limit or rejected
  key shows only its usual message.
- OpenAI-compatible: a wrong or missing number discards the answer, even with topics in it,
  after exactly one request. Other providers never get the number image.
- One unreadable photo is named in the review. If all are unreadable, nothing is created.
- A ninth image, too much data, and a text file renamed to `.jpg` are refused.
- Ollama's context size allows for images, with the minimum for a small one.
- HEIC is detected by content with a wrong name and with no type. A JPEG named `.heic` is
  treated as a JPEG.
- HEIC uses the browser's decoder when it works and the converter when it doesn't. The
  converter isn't loaded for other images, and no request leaves for another server.
- A HEIC photo that can't be converted shows its message, and the others stay.
- An image-only PDF shows the new message.
- Image data and keys never appear in logs or errors.

**Dates**
- "TBD" survives an unrelated save. `2026-02-30` is refused as a new value.
- An exam covering three modules is edited once and saved to all three.
- A new module joins a final that covers every module, but not a quiz that covers one. Its
  topics are then planned before the final, or reported as missed.
- Removing the only module of a date blocks Save until the date is moved or removed. The
  server refuses a date without a module and an unlisted removed date.
- The "no upcoming date" message appears for no date, only "TBD", and only past dates.
- Unticking a suggested module drops its topics and its links to suggested dates.
- Setting one of three undated quizzes leaves two undated. Two identical undated rows in
  one module both survive a save.

**Data**
- A version 1 database upgrades with its data intact. The old JSON import still
  works, and still rolls back on a bad file.
- A version 1 export without `files` imports. A new export restores the list.

**Frontend**
- Unsaved-changes panel, Undo, finished-topic confirmation, date choice, 409 message,
  and progress with two topics of the same name.

**Manual:** the three sample syllabi plus a second file each, in a browser and in
Docker with its own project name and volume. Also real iPhone HEIC photos, some rotated, in Safari,
Chrome, Edge and Firefox, with the network off in the Docker build, with one local model that reads images and one that doesn't. Testing a
hosted provider uses the user's key, so it needs their agreement first.

## Docs to update

`README.md`, `brd.md`, `CLAUDE.md`, and `docs/` API, DATABASE, AI_PROMPTS, FRONTEND,
DECISIONS and ERRORS. The images PR also adds the converter's licence and source link.

## Known limits

- Matching depends on the model. Missed matches appear as new topics to untick. A wrong match
  keeps a new topic out of the suggestions. The review lists what was matched to what, so the
  student can notice and type the topic in.
- Stopping a read doesn't stop the provider's work, which may still be charged for.
- Long textbooks won't fit in a local model, which is limited to about 32,000 tokens
  (`services/providers/ollama.js:7`). The existing "too long" message appears.
- A local model may fit only a few photos at once, for the same reason.
- Small or handwritten text may be misread. The review is the safeguard.
- Two assessments with different descriptions aren't recognised as one exam unless
  the AI links them.

## Corrections made while planning the files PR

Checked against the merged editor and a scratch copy. Each is also made in its section above.

| Correction | Why |
|---|---|
| The message for a PDF without text mentions photos only from the images PR | The files PR can't read photos |
| A PDF that can't be read gets its own 400 | `pdf-parse` throws, which is a generic 500 today (checked) |
| Suggestions, not only reading, lock the editor and count as unsaved | They refer to the draft that was sent |
| Rules for several dates in one undated group, and for two assessments on one day | The design didn't cover them |
| `alsoIn` is a key; `sameDayAs` is new | The screen shows the module's number |
| `matched` replaces `matchedCount`, and the review can list it | A count gives no way to notice a wrong match |
| Suggested dates carry the file's type and description, and `matchedDates` lists the rest | A quiz wrongly matched to the final was saved as the final, or disappeared (found in review) |
| `flaggedModules` is removed | Only the removed screen used it |
| Hosted providers also receive the course's topic names and dates | Matching needs them. Settings and the README will say so |
