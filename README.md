# StudyOS

**Turns your syllabus into a day-by-day study plan, and helps you work through it every day.**

![Opening the sample semester, timing a topic, recalling two others from memory, looking at the progress and adding a to-do](docs/images/demo.gif)

Give it a syllabus as a PDF, as photos or as text. The AI model you choose, hosted or on your
own computer, finds the topics and exam dates. StudyOS then spreads the topics over the days
you can study, with the ones for the next exam first.

Then open it each day. It shows what to study, times it, keeps your notes and homework, and
asks you about finished topics again later. It runs on your computer, without an account, and
keeps its data there.

## Quickstart

You need [Docker](https://docs.docker.com/get-started/get-docker/).

```bash
git clone https://github.com/Kaustubh-Pasu/studyos.git
cd studyos
docker compose up -d --build
```

Open **http://localhost:3000** and choose **Explore a sample**. It loads a made-up semester with
four courses, and needs no syllabus or AI key. To add your own courses, remove the sample in
**Courses** and pick an AI provider in **Settings**.

| | |
|---|---|
| Stop | `docker compose down` |
| Update | `git pull`, then `docker compose up -d --build` |
| Back up | **Settings → Your data → Export** |

Your courses and progress stay when you stop, update or rebuild. See [Your data](#your-data).

---

## What it does

![The Today screen: the semester as a path with every exam on it, today's topics, what is coming up and the hours of the next days](docs/images/today.png)

**Every day**

- **Shows today's work.** Today lists the topics planned for the day, your to-dos and what is due
  for recall. Finish a topic, or move it to the next day.
- **Times your studying.** Count up, or work in rounds of 25 or 50 minutes with breaks. The time
  counts for the topic.
- **Gives each topic a page.** Take notes that save themselves and write recall cards. With an AI
  provider, get a study guide and suggested cards too.
- **Brings topics back.** A finished topic returns the next day for you to explain from memory, and
  then after longer gaps as you remember it. The AI can check a typed answer.
- **Keeps your homework.** Type `essay fri 5pm #bio`, and StudyOS reads the day, time and course.
- **Shows how it is going.** Study time, streaks, how much you remember, and the grade you need on
  what is left to reach your target.
- **Reminds you.** Browser reminders and a calendar feed, with [some limits](#reminders-calendar-and-app).

![The Progress screen: this week's study time, the streak, a map of study days, time by course and the recall forecast](docs/images/progress.png)

**The plan**

- **Reads your syllabus.** PDF, pasted text, or up to 8 photos and screenshots, including
  iPhone photos (HEIC), which are converted in your browser.
- **Lets you fix what the AI got wrong.** Correct names, difficulty and dates, and add,
  move or remove topics, right after the upload or any time later. The plan follows.
- **Plans every topic.** Harder topics get more time, and the next exam comes first. If the work
  won't fit in your hours before an exam, StudyOS says which one and what would fix it.
- **Recovers from missed days.** Replan with one button, or tell the assistant what changed.
  Finished work is stored apart from the plan, so rescheduling never erases it.
- **Takes more material later.** Add slides, notes or a newer syllabus to a course. StudyOS
  shows what is new and which dates differ, and you choose what to add.
- **Works with your AI.** Gemini, OpenAI, Anthropic, Mistral, Ollama, LM Studio or any
  OpenAI-compatible server.
- **Gives you your data.** See what is stored, export it, import it or delete it all.

![The month, with the topics of each day and every quiz and exam in its course's color](docs/images/calendar.png)

AI is only needed to read a syllabus or an added file, for the setup and reschedule chats, and for
guides, suggested cards and answer checks. Everything else works without it.

It has a light and a dark theme, and adapts to a phone's screen.

![StudyOS at phone size: today's plan, a recall card in the dark theme, and the week's study time with a map of study days](docs/images/phone.png)

### Keyboard shortcuts

| Keys | What they do |
|---|---|
| `⌘K` or `Ctrl+K`, or `/` | Search for a screen, topic or action, or add a to-do |
| `g` then `t`, `s`, `r`, `c` or `p` | Go to Today, Schedule, Recall, Courses or Progress |
| `Space`, then `1` to `4` | In Recall: show the answer, then rate how well you remembered |
| `?` | List the shortcuts |
| `Escape` | Close search, the shortcut list or the focus mode |

Single keys do nothing while you are typing in a field.

### Reminders, calendar and app

Reminders and the calendar are in **Settings**.

- **Reminders** only arrive while StudyOS is open in a tab, or installed and running. Nothing is
  sent when it is closed. There is one at a time you choose, and one in the evening if work is left.
- **The calendar feed** has your plan, exams and to-dos. A calendar app on the same computer can
  subscribe to its address. A calendar on another device, or a web calendar such as Google Calendar,
  can't reach an address on `localhost`: download the `.ics` file and import it there. That copy
  doesn't update itself, so download it again after the plan changes.
- **As an app:** browsers that support it can install StudyOS, so it opens in its own window. It
  still needs StudyOS running on your computer.

---

## AI providers

Pick a provider in **Settings**, or set it in `.env`. You only need one.

| Provider | What you need | `.env` |
|---|---|---|
| Google Gemini | [API key](https://aistudio.google.com/apikey) | `GEMINI_API_KEY` |
| OpenAI | [API key](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` |
| Anthropic | [API key](https://platform.claude.com/settings/keys) | `ANTHROPIC_API_KEY` |
| Mistral | [API key](https://console.mistral.ai/api-keys) | `MISTRAL_API_KEY` |
| Local (Ollama) | [Ollama](https://ollama.com) running, with a model pulled | `OLLAMA_BASE_URL` |
| LM Studio | [LM Studio](https://lmstudio.ai) with its local server started | `LMSTUDIO_BASE_URL` |
| OpenAI-compatible | The URL of any server with an OpenAI-style chat API | `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY` |

In Settings, **Load models** lists what the provider offers and checks that the
connection works. In `.env`, set `AI_PROVIDER` and `AI_MODEL`.

- **Privacy:** hosted providers receive the text of your files, your photos and your chat messages.
  Adding a file to a course also sends the course's topic names and dates, so new topics can
  be matched to yours. A guide, suggested cards or an answer check sends the names of the topic, its
  module, its course and the topics before and after it, the difficulty, and **your notes on the
  topic**. Suggesting cards also sends the questions you already have, and a check sends the answer
  you typed. This happens only when you press the button. Ollama and LM Studio keep all of this on
  your own computer. StudyOS keeps only the names of your files.
- **Photos** need a model that reads images. StudyOS checks this before it sends them, or
  passes on the provider's refusal, so a text-only model can't invent a course.
- **Stopping a read:** StudyOS stops waiting, but the provider may still finish the request
  and charge for it.
- **Local model quality:** reading a syllabus means returning a lot of
  structured JSON. Very small models often get this wrong. They may also take a new topic for
  one you already have; the review shows each match.
- **LM Studio:** load the model with a context length large enough for your
  syllabus. StudyOS can't set this for you.
- **Docker:** Ollama and LM Studio are reached at `host.docker.internal`. On
  Linux they must also listen beyond `127.0.0.1`, e.g. `OLLAMA_HOST=0.0.0.0`.

**Adding a provider:** if it has an OpenAI-style chat API, add one entry to
`backend/src/services/providers/catalog.js`. Otherwise, add an adapter next to
it with `generate` and `listModels`.

---

## Local development

Needs **Node.js 24 or newer**, because the backend uses the built-in `node:sqlite`. Run each
half in its own terminal:

```bash
cd backend && npm install && npm run dev     # http://localhost:3001
cd frontend && npm install && npm run dev    # http://localhost:5173
```

Run the tests with `npm test` in either folder.

| Layer | Technology |
|---|---|
| Frontend | React 18 and Vite 8, plain JSX, one stylesheet (`frontend/src/index.css`) |
| Backend | Node.js 24 and Express 4 |
| Storage | SQLite (`node:sqlite`, built into Node) |
| Tests | Jest and Supertest (backend), Vitest and Testing Library (frontend) |
| Deployment | Docker Compose: a Node image, and nginx for the built frontend |

---

## Environment variables

All optional. To use them, copy `.env.example` to `.env`. Values saved in Settings take priority
over the AI ones.

| Variable | Description |
|---|---|
| `AI_PROVIDER` | `gemini`, `openai`, `anthropic`, `mistral`, `ollama`, `lmstudio` or `openai-compatible`. |
| `AI_MODEL` | Model for `AI_PROVIDER`. Only Gemini has a default (`gemini-2.5-flash`). |
| `GEMINI_MODEL` | Gemini model, used when `AI_MODEL` doesn't apply. |
| Provider keys and URLs | See [AI providers](#ai-providers). |
| `DATA_DIR` | Overrides where the database and `settings.json` are stored (defaults to `backend/data`; set to `/app/data` in Docker). |
| `PORT` | Backend port (defaults to `3001`). |
| `HOST` | Interface the backend listens on. Defaults to `127.0.0.1`, so only this computer can connect; the Docker image sets `0.0.0.0`. Opening it up is not enough on its own: see [Using your own server](#using-your-own-server). |
| `ALLOWED_HOSTS` | Extra host names or addresses StudyOS may be opened with, separated by commas, without `http://` or a port. Empty by default: only `localhost`, `127.0.0.1` and `[::1]` are answered. `*` doesn't work. |
| `STUDYOS_IN_DOCKER` | Set by the Docker image so Settings can explain that the data is in a Docker volume. You don't need to set it. |
| `FRONTEND_URL` | The address the frontend is opened at, without a slash at the end (defaults to `http://localhost:5173` and `http://localhost:3000`). Pages at other addresses can't change anything. |
| `VITE_API_BASE` | Frontend build-time override for the backend URL (defaults to `http://localhost:3001`). |

### Using your own server

> **StudyOS has no login.** Anyone who can reach it can read, change and delete
> your data. Only run it on a network you trust.

**Recommended: an SSH tunnel.** Nothing needs to be opened up or configured. With
the Docker setup running on the server, run this on your own computer and open
`http://localhost:3000`:

```bash
ssh -L 3000:localhost:3000 -L 3001:localhost:3001 you@your-server
```

**To open it by the server's name instead**, all of these must change. The example
uses Docker and a server called `studyos.home`:

1. `ALLOWED_HOSTS=studyos.home` in `.env`.
2. `FRONTEND_URL: http://studyos.home:3000` under the backend's `environment` in
   `docker-compose.yml`, which doesn't pass it through by default.
3. `VITE_API_BASE: http://studyos.home:3001` under the frontend's build `args` in
   `docker-compose.yml`. Rebuild afterwards with `docker compose up -d --build`.
4. Both `ports` entries in `docker-compose.yml`, which are published on
   `127.0.0.1` only. Without Docker, set `HOST` instead.

Steps 1 to 3 were tested with a second host name on one computer. Opening StudyOS
from another computer, by tunnel or by name, has not been tested.

**Updating from an older version?** If you already open StudyOS from another
computer by its name or address, set `ALLOWED_HOSTS` or it will stop loading. If you
open it through a proxy and saving is refused, set `FRONTEND_URL` to the address you
open.

---

## Your data

**Settings → Your data** shows what is stored and where, and lets you:

- **Export** everything to `studyos-YYYY-MM-DD.json`: courses, study days and hours, the plan,
  finished work, notes, guides, recall cards with their reviews, study time, to-dos, grades and the
  names of your files. The files themselves, API keys and AI settings are not included.
  The file does show your notes, grades and progress, so check before sharing it.
- **Import** a file in one of two ways:
  - **Add courses** — pick courses to add to yours, with their notes, guides, recall cards,
    grades and to-dos. Your hours and finished work stay the same, and unfinished work is
    replanned from today. Finished work, study time and recall history in the file are left out
    unless you ask for them.
  - **Replace everything** — restore a backup exactly as it was exported. Your
    AI settings are kept.
- **Delete everything** — courses, plan, progress, hours, notes, recall cards, study time,
  to-dos, grades and saved AI settings, including API keys. There is no undo, so export first. Keys set in `.env` and
  files you already exported are not deleted.

### Where it is

Your data is in two files, and never leaves your computer except for what your AI
provider has to read:

| File | Holds |
|---|---|
| `studyos.db` | Courses, study hours, the plan, finished work, notes, guides, recall cards, study time, to-dos and grades ([SQLite](docs/DATABASE.md)) |
| `settings.json` | AI provider, model and API keys, as plain text |

PDFs and photos are read once and not kept; only their names are.

Your browser keeps the theme, the reminder times, a running focus timer, and study time or notes
that couldn't be saved yet. Export leaves these out. **Delete everything** removes them from the
browser you use it in, except the reminder times: turn reminders off in Settings.

With Docker, both files are in a Docker volume, `studyos_backend_data` (named after the
folder you cloned into). It stays when you stop,
update or rebuild StudyOS. Only `docker compose down -v` deletes it. You can't open a
volume in Finder or File Explorer, so to copy the files themselves, stop the backend first
so no write is half-finished:

```bash
docker compose stop backend
docker compose cp backend:/app/data ./studyos-backup
docker compose start backend
```

Without Docker, they are in `backend/data/`.

### Upgrading from the JSON version

Older versions kept data in `courses/`, `preferences.json` and `schedule.json`.
On first start, StudyOS imports them into the database automatically and leaves
the old files untouched. See [`docs/DATABASE.md`](docs/DATABASE.md).

---

## Project layout

```
studyos/
├── backend/src/
│   ├── index.js         # Express app
│   ├── routes/          # one file per part of the API, such as schedule, topics or cards
│   ├── services/
│   │   ├── ai.js            # every AI feature: asks, checks the answer, asks once more
│   │   ├── studyHelp.js     # pure: prompts and checks for guides, cards and answers
│   │   ├── providers/       # one adapter per kind of AI provider
│   │   ├── scheduler.js     # pure: places work and finds what won't fit
│   │   ├── planner.js       # loads data, runs the scheduler, saves the plan
│   │   ├── suggestions.js   # pure: what an added file would change
│   │   ├── recall.js        # pure: when a recall card comes back
│   │   ├── insights.js      # pure: study time, streaks and recall in numbers
│   │   ├── gradeMath.js     # pure: the grade so far and what is needed
│   │   ├── icsFile.js       # the calendar file
│   │   └── …                # the course editor, export and import
│   ├── db/              # SQLite storage, schema versions, one-time import of older data
│   ├── lib/             # paths, dates, uploads, images, errors, AI settings
│   └── __tests__/
├── frontend/
│   ├── public/          # icons, the app manifest and the service worker
│   └── src/
│       ├── App.jsx      # which screen is shown
│       ├── components/  # one file per screen or part of one
│       ├── lib/         # API calls, hooks such as the focus timer, and pure helpers
│       └── index.css    # the whole design, from tokens to screens
├── docs/                # the documents below, and the pictures in this file
└── docker-compose.yml
```

## Documentation

- [`brd.md`](brd.md): product requirements
- [`docs/API.md`](docs/API.md): backend routes
- [`docs/DATABASE.md`](docs/DATABASE.md): the SQLite schema and the import of older data
- [`docs/AI_PROMPTS.md`](docs/AI_PROMPTS.md): the AI prompts and what they return
- [`docs/FRONTEND.md`](docs/FRONTEND.md): components, view flow and the design
- [`docs/DECISIONS.md`](docs/DECISIONS.md): what was chosen, and why
- [`docs/ERRORS.md`](docs/ERRORS.md): error messages and their fixes

## Scope

StudyOS is built for one person, on their own computer or a private server they control. There is
no login, no multi-user support and no cloud service, which keeps it simple to run yourself.

## License

MIT, see [`LICENSE`](LICENSE). The licenses of the software in the app are in
[`third-party-licenses.txt`](frontend/public/third-party-licenses.txt).
