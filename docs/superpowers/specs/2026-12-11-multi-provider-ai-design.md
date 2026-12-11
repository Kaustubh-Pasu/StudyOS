# Multi-provider AI — Design

**Date:** 2026-12-11
**Status:** Approved

Items marked **(call)** were decided by the author, not requested. Correct any
of them before implementation.

---

## Intent

StudyOS is open source, so whoever clones it should be able to use the model
they already have, hosted or local. Today it only works with Gemini.

## Goals

- Choose a provider in Settings. Syllabus parsing, supplement parsing, setup
  chat and rescheduling all use it.
- Local providers work with no API key and no internet connection.
- Existing Gemini users change nothing. Their saved key and model keep working.
- Adding another OpenAI-style provider takes one registry entry.
- Provider failures tell the user what to fix.

## Non-goals

- A different provider per feature, or automatic failover between providers.
- Showing responses token by token in the UI.
- Downloading or managing local models from StudyOS.
- Changing what the prompts ask for, or the deterministic scheduler.

## Anti-goals

- Silently cutting off a long syllabus.
- Sending a saved API key to a server it wasn't saved for.
- Provider-specific branches in routes or prompts.

## Constraints

- Plain JavaScript (CommonJS) on Node 20. The current `openai` package requires
  Node 22, so the OpenAI-style adapter uses Node's built-in `fetch`.
- Writes to `settings.json` stay atomic. Raw keys are never returned by the API.
- The backend also ships inside the Electron app, so dependencies must install
  with a plain `npm install --omit=dev`.

---

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | One OpenAI-style adapter, plus small ones for Anthropic, Gemini and Ollama | We maintain about four small files |
| B | Vercel AI SDK | Least code, but a package for most providers and regular major upgrades |
| C | An official SDK for each provider | Near-identical files; every new provider needs new code |

A was chosen because it makes providers easy to add without a large dependency.

---

## Providers

| id | Label | Adapter | Key | Server URL |
|---|---|---|---|---|
| `gemini` | Google Gemini | gemini | required | fixed |
| `openai` | OpenAI | openaiStyle | required | fixed |
| `anthropic` | Anthropic | anthropic | required | fixed |
| `mistral` | Mistral | openaiStyle | required | fixed |
| `ollama` | Local (Ollama) | ollama | none | editable, default `http://localhost:11434` |
| `lmstudio` | LM Studio | openaiStyle | none | editable, default `http://localhost:1234/v1` |
| `openai-compatible` | OpenAI-compatible | openaiStyle | optional | required, no default |

**Default models (call):** only Gemini keeps a default (`gemini-2.5-flash`).
For the others the user picks from a list loaded from the provider. Model names
written into the code go stale, and we can't know what is installed locally.

## Backend structure

```
backend/src/
├── lib/settings.js             # read, write, legacy Gemini fallback, env vars
└── services/
    ├── ai.js                   # prompts, validation, retry, the 4 feature functions
    └── providers/
        ├── index.js            # registry, generateText(), listModels()
        ├── openaiStyle.js
        ├── anthropic.js        # only importer of @anthropic-ai/sdk
        ├── gemini.js           # only importer of @google/generative-ai
        ├── ollama.js
        └── errors.js           # ProviderError { status, message }
```

`services/gemini.js` is removed and its logic moves to `ai.js`. The exported
functions keep their names and signatures, so routes only change an import.

Every adapter implements:

```js
generate({ config, system, messages, json }) // → string
listModels({ config })                       // → string[]
```

`config` is `{ apiKey, baseUrl, model }`. Messages use roles `user` and `model`,
as `/chat` does today; each adapter translates `model` to its provider's name.

### Adapter behavior

- **openaiStyle:** `POST {baseUrl}/chat/completions`, `GET {baseUrl}/models`.
  JSON mode (`response_format: json_object`) is a registry flag: on for OpenAI
  and Mistral, off for LM Studio and OpenAI-compatible, because LM Studio
  rejects it. Those rely on the prompt and the existing retry.
- **ollama:** `POST /api/chat` with `format: "json"`, `GET /api/tags`. It uses
  the native API because the OpenAI-style one can't set context length.
  `num_ctx` is sized from the prompt plus room for the answer, between 8,192 and
  32,768 tokens **(call)**. Above that it returns an error, never a cut-off prompt.
- **anthropic:** official SDK, streamed to a final message, `max_tokens` 32,000.
  No sampling or thinking options are sent, because support varies by model. A
  `refusal` stop reason becomes a clear error. Server-side fallback to another
  model is not enabled **(call)**: the app should use only the model you chose.
- **gemini:** same SDK calls as today.
- OpenAI-style and Ollama requests stream internally and return the full text.
  Otherwise a slow local model can hit Node's 5-minute wait for a response.
- An answer cut off by the output limit becomes an error that says so.

### Shared parsing

`extractJSON` also strips a leading `<think>…</think>` block, which some local
reasoning models put in their answer. The retry after a bad answer stays; it
does not retry provider errors such as a rejected key.

---

## Settings

### `settings.json`

```json
{
  "provider": "ollama",
  "providers": {
    "gemini": { "apiKey": "…", "model": "gemini-2.5-flash" },
    "ollama": { "baseUrl": "http://localhost:11434", "model": "…" }
  }
}
```

Each provider keeps its own values, so switching back and forth loses nothing.
An old file (`geminiApiKey`, `model`) is read as Gemini settings and converted
on the next save.

### Environment variables

`AI_PROVIDER`, `AI_MODEL` (applies to the `AI_PROVIDER` provider),
`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MISTRAL_API_KEY`, `OLLAMA_BASE_URL`,
`LMSTUDIO_BASE_URL`, `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY`,
plus the existing `GEMINI_API_KEY` and `GEMINI_MODEL`. Saved settings win over
environment variables. The default provider is `gemini`.

### API

- `GET /settings` → `{ provider, ready, providers: [{ id, label, keyMode,
  hasKey, urlEditable, baseUrl, model }] }`. `ready` means the active provider
  has the key, URL and model it needs; it does not contact the provider.
  Environment keys count, which also removes today's "Add your key" banner for
  Docker users who set the key in `.env`.
- `PUT /settings` with `{ provider, apiKey?, baseUrl?, model? }` saves that
  provider and makes it active. A blank key keeps the saved one.
- `POST /settings/models` with `{ provider, apiKey?, baseUrl? }` → `{ models }`.
  Uses the unsaved form values, so it also works as a connection test.

**Key safety:** if the server URL's origin changes, the stored key is dropped on
save and not used when loading models. The user must enter it again.

`hasGeminiKey` is removed. The bundled frontend is its only consumer.

### Settings screen

```
AI provider
Provider      [ Local (Ollama)            v ]
Server URL    [ http://localhost:11434      ]
Model         [ pick or type…             v ]  [ Load models ]
              Found 4 models.
[ Save ]
```

- Fields appear only when the provider uses them (no key field for Ollama).
- The model field accepts typed text, for servers that don't list models.
- Save is enabled once the required fields are filled. A saved key counts.
- The App banner becomes "Choose an AI provider in Settings…", shown when
  `ready` is false.

---

## Errors

Adapters throw `ProviderError` with a safe message. Keys never appear in errors
or logs. `/upload`, `/chat` and `/settings/models` return its status and message.
Unexpected errors in `/chat` still return "Chat failed."

| Case | Status | Example message |
|---|---|---|
| Missing key, URL or model | 400 | Choose a model for Ollama in Settings. |
| Key rejected | 400 | Mistral rejected the API key. Check it in Settings. |
| Model not found | 400 | Ollama doesn't have "x". Load models in Settings. |
| Input too long | 400 | This text is too long for the local model. |
| Rate limited | 429 | OpenAI's rate limit was reached. Try again shortly. |
| Server unreachable | 502 | Can't reach LM Studio at http://… Is it running? |
| Other provider failure | 502 | Anthropic returned an error (500). |

## Docker

Inside a container, `localhost` is the container itself. Compose sets
`OLLAMA_BASE_URL` and `LMSTUDIO_BASE_URL` to `host.docker.internal`, adds the
`extra_hosts` entry Linux needs, and passes the new variables through. The
README notes that on Linux the local server must listen beyond `127.0.0.1`.

## Testing

- **Adapters:** request shape, role translation, streamed responses split across
  chunks, model lists, and each error case, with `fetch` and SDKs mocked.
- **ai.js:** existing Gemini feature tests move over, plus `<think>` stripping
  and no retry on provider errors.
- **Settings:** legacy file, env precedence, per-provider values, blank key, key
  dropped when the origin changes, raw key never returned.
- **Frontend:** fields per provider, loading models, saving, errors, banner.
- **Manual:** one real run against whichever local server or key is available.
  Providers that weren't tested live will be listed as such.

## Docs to update

`CLAUDE.md` (stack table, structure, AI convention), `README.md`, `.env.example`,
`brd.md`, and `docs/` API, DATABASE, AI_PROMPTS, FRONTEND, DECISIONS, ERRORS.

## Left to the builder

Exact wording, CSS, helper names, and how the token estimate is calculated, as
long as it overestimates rather than underestimates.
