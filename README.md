# StudyOS

**Turns your syllabus into a day-by-day study plan, so you know what to study today and
not only what's due.**

![Opening the sample semester, finishing today's topics and looking at the month](docs/images/demo.gif)

Give it a syllabus as a PDF, as photos or as text. The AI model you choose, hosted or on your
own computer, finds the topics and exam dates. StudyOS then spreads the topics over the days
you can study, with the ones for the next exam first. It runs on your computer, without
an account, and keeps its data there.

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

It has a light and a dark theme, and adapts to a phone's screen.

![StudyOS at phone size: today's plan, the month in the dark theme, and a syllabus added as photos](docs/images/phone.png)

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
  be matched to yours. Ollama and LM Studio keep all of this on your own computer. StudyOS
  keeps only the names of your files.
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

- **Export** everything to `studyos-YYYY-MM-DD.json`: courses, study days and
  hours, the plan, finished work and the names of your files. The files themselves, API keys
  and AI settings are not included.
  The file does show your progress and hours, so check before sharing it.
- **Import** a file in one of two ways:
  - **Add courses** — pick courses to add to yours. Your hours and finished work
    stay the same, and unfinished work is replanned from today. Finished work in
    the file is left out unless you ask for it.
  - **Replace everything** — restore a backup exactly as it was exported. Your
    AI settings are kept.
- **Delete everything** — courses, plan, progress, hours and saved AI settings,
  including API keys. There is no undo, so export first. Keys set in `.env` and
  files you already exported are not deleted.

### Where it is

Everything is in two files, and never leaves your computer except for what your AI
provider has to read:

| File | Holds |
|---|---|
| `studyos.db` | Courses, study hours, the plan and finished work ([SQLite](docs/DATABASE.md)) |
| `settings.json` | AI provider, model and API keys, as plain text |

PDFs and photos are read once and not kept; only their names are.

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
│   ├── routes/          # upload, chat, preferences, schedule, courses, settings, data
│   ├── services/
│   │   ├── ai.js            # prompts and checks for every AI feature
│   │   ├── providers/       # one adapter per kind of AI provider
│   │   ├── scheduler.js     # pure: places work and finds what won't fit
│   │   ├── planner.js       # loads data, runs the scheduler, saves the plan
│   │   ├── suggestions.js   # pure: what an added file would change
│   │   └── …                # the course editor, export and import
│   ├── db/              # SQLite storage, schema versions, one-time import of older data
│   ├── lib/             # paths, dates, uploads, images, errors, AI settings
│   └── __tests__/
├── frontend/src/
│   ├── App.jsx          # which screen is shown
│   ├── components/      # one file per screen or part of one
│   ├── lib/             # API calls and pure helpers, each with its tests
│   └── index.css        # the whole design, from tokens to screens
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
