# Multi-provider AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let StudyOS run on Gemini, OpenAI, Anthropic, Mistral, Ollama, LM Studio or any OpenAI-compatible server, chosen in Settings.

**Architecture:** A data-only catalog describes each provider. Four adapters share one interface, and `services/ai.js` holds the prompts, validation and retry. Routes call `ai.js` and never see a provider.

**Tech Stack:** Node 20, Express 4, CommonJS, built-in `fetch`, `@google/generative-ai`, `@anthropic-ai/sdk`, React 18, Jest, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-multi-provider-ai-design.md`

## Global Constraints

- Plain JS/JSX, no TypeScript. Must run on Node 20. Do not add the `openai` package.
- Only `providers/anthropic.js` imports `@anthropic-ai/sdk`; only `providers/gemini.js` imports `@google/generative-ai`.
- Data paths go through `lib/paths.js`. Writes are atomic (`.tmp`, then `rename`).
- Raw API keys never appear in API responses, errors or logs.
- Frontend requests use `API_BASE`.
- No provider-specific branches in routes or `ai.js`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A server URL typed with a trailing slash, or not a URL at all: the slash is ignored; a bad URL gets a 400 naming the field. (Tasks 1, 6)
2. A small model that never returns usable JSON: a readable message suggesting a more capable model, not "Chat failed." (Task 5)
3. An Ollama model whose own context limit is below 32,768: an error, not a prompt cut off by the server. (Task 3)
4. `settings.json` naming an unknown provider, or holding invalid JSON: the app falls back to the default provider. (Task 1)
5. Switching provider while "Load models" is still running: the late answer is ignored. (Task 7)

## File Structure

| File (under `backend/src/`) | Responsibility |
|---|---|
| `services/providers/catalog.js` | Provider data only. Separate from `index.js` so `lib/settings.js` can read it without loading adapters |
| `services/providers/errors.js` | `ProviderError` and the shared error messages |
| `services/providers/http.js` | `fetch` wrapper, error mapping, line-by-line stream reader |
| `services/providers/{openaiStyle,ollama,anthropic,gemini}.js` | Adapters |
| `services/providers/index.js` | `generateText`, `listModels` |
| `services/ai.js` | Prompts, validation, retry (replaces `services/gemini.js`) |
| `lib/settings.js` | Read, write and resolve settings |
| `routes/settings.js` | HTTP only |

Frontend: new `components/AiProviderSettings.jsx`, used by `Settings.jsx`.

---

### Task 1: Catalog, errors and settings

**Files:**
- Create: `services/providers/catalog.js`, `services/providers/errors.js`, `lib/settings.js`
- Test: `__tests__/settingsLib.test.js`

**Interfaces — Produces:**

```js
// catalog.js
PROVIDERS        // array of { id, label, adapter, keyMode, urlEditable, baseUrl, defaultModel, jsonMode, env }
                 // keyMode: 'required' | 'optional' | 'none'; env: { apiKey?, baseUrl?, model? } = variable names
DEFAULT_PROVIDER // 'gemini'
getProvider(id)  // entry or null

// errors.js
class ProviderError extends Error { constructor(message, status = 502) }

// lib/settings.js
readSettings()                        // { provider: string|null, providers: {} }, legacy file already converted
writeSettings(settings)               // atomic, creates the data dir
activeProviderId(settings)            // saved > AI_PROVIDER > DEFAULT_PROVIDER; unknown ids are skipped
resolveConfig(id, overrides = {}, settings = readSettings())
                                      // { id, label, apiKey, baseUrl, model }; '' when unset; overrides: { apiKey, baseUrl, model }
missingField(config)                  // 'apiKey' | 'baseUrl' | 'model' | null
normalizeBaseUrl(value)               // trims, drops trailing slashes; throws ProviderError 400 unless http(s)
```

Catalog values:

| id | label | adapter | keyMode | baseUrl | jsonMode | env |
|---|---|---|---|---|---|---|
| gemini | Google Gemini | gemini | required | `''` | – | GEMINI_API_KEY, GEMINI_MODEL |
| openai | OpenAI | openaiStyle | required | `https://api.openai.com/v1` | true | OPENAI_API_KEY |
| anthropic | Anthropic | anthropic | required | `''` | – | ANTHROPIC_API_KEY |
| mistral | Mistral | openaiStyle | required | `https://api.mistral.ai/v1` | true | MISTRAL_API_KEY |
| ollama | Local (Ollama) | ollama | none | `http://localhost:11434` | – | OLLAMA_BASE_URL |
| lmstudio | LM Studio | openaiStyle | none | `http://localhost:1234/v1` | false | LMSTUDIO_BASE_URL |
| openai-compatible | OpenAI-compatible | openaiStyle | optional | `''` | false | OPENAI_COMPATIBLE_API_KEY, OPENAI_COMPATIBLE_BASE_URL |

The last three have `urlEditable: true`. Only `gemini` has a `defaultModel`: `gemini-2.5-flash`.

Resolution order is override, saved, environment, default. `AI_MODEL` applies only to the provider named by `AI_PROVIDER`, and beats `GEMINI_MODEL`.

**Key rule:** a saved key is used only if the resolved URL has the same origin as the URL it was saved with. An environment key is used only if it has the same origin as that provider's environment or default URL. Providers with fixed URLs ignore a `baseUrl` override.

- [ ] **Step 1: Install dependencies.** `cd backend && npm ci && npm test`. Expected: the existing suite passes.
- [ ] **Step 2: Write failing tests** (temp `DATA_DIR`; restore `process.env` after each):

```js
// legacy file { geminiApiKey: 'k', model: 'm' }
expect(resolveConfig('gemini')).toMatchObject({ apiKey: 'k', model: 'm' });
expect(activeProviderId(readSettings())).toBe('gemini');
// defaults and env precedence
expect(resolveConfig('gemini').model).toBe('gemini-2.5-flash');
expect(resolveConfig('lmstudio').baseUrl).toBe('http://localhost:1234/v1');
// AI_PROVIDER=mistral, AI_MODEL=x
expect(resolveConfig('mistral').model).toBe('x');
expect(resolveConfig('openai').model).toBe('');
// saved openai-compatible { baseUrl: 'https://a.test/v1', apiKey: 'k' }
expect(resolveConfig('openai-compatible', { baseUrl: 'https://a.test/v2' }).apiKey).toBe('k');
expect(resolveConfig('openai-compatible', { baseUrl: 'https://b.test/v1' }).apiKey).toBe('');
expect(resolveConfig('openai', { baseUrl: 'https://b.test' }).baseUrl).toBe('https://api.openai.com/v1');
// env key and env URL for a.test, saved URL b.test
expect(resolveConfig('openai-compatible').apiKey).toBe('');
// bad files: '{oops' and { provider: 'nope' }
expect(activeProviderId(readSettings())).toBe('gemini');
expect(normalizeBaseUrl(' http://x:1/v1// ')).toBe('http://x:1/v1');
expect(() => normalizeBaseUrl('localhost')).toThrow(/Server URL/);
expect(() => normalizeBaseUrl('file:///etc/passwd')).toThrow(/Server URL/);
expect(missingField(resolveConfig('ollama'))).toBe('model');
```

- [ ] **Step 3: Run** `npx jest settingsLib`. Expected: FAIL, module not found.
- [ ] **Step 4: Implement** the three files to the interfaces above.
- [ ] **Step 5: Run** `npx jest settingsLib`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(backend): provider catalog and per-provider settings`

---

### Task 2: OpenAI-style adapter

**Files:**
- Create: `services/providers/http.js`, `services/providers/openaiStyle.js`
- Test: `__tests__/openaiStyle.test.js`

**Interfaces:**
- Consumes: `ProviderError`; `config` from `resolveConfig`.
- Produces:

```js
// http.js
request(config, path, { method, headers, body })  // → Response; throws ProviderError
readLines(response)                               // async generator of complete text lines
providerHttpError(config, status, detail)         // → ProviderError
// every adapter
generate({ config, system, messages, json })      // → Promise<string>; system may be ''
listModels({ config })                            // → Promise<string[]>, sorted
```

Error messages, shared by all adapters through `providerHttpError`:

| Condition | Status | Message |
|---|---|---|
| 401, 403 | 400 | `{label} rejected the API key. Check it in Settings.` |
| 404 | 400 | `{label} couldn't find the model "{model}". Check the model and server URL in Settings.` |
| 429 | 429 | `{label}'s rate limit was reached. Try again shortly.` |
| other 4xx | 502 | `{label} returned an error ({status}): {detail}` |
| 5xx | 502 | `{label} returned an error ({status}).` |
| `fetch` rejects | 502 | `Can't reach {label} at {baseUrl}. Is it running?` |
| output limit | 502 | `{label}'s answer was cut off. Try a shorter text or another model.` |

`detail` is the provider's `error.message` (or `error` when it is a string), with the API key replaced by `[key]`, at most 200 characters.

- [ ] **Step 1: Write failing tests** with `global.fetch` mocked to return real `Response` objects:
  - Posts to `{baseUrl}/chat/completions` with `stream: true`, the model, `system` first, and role `model` sent as `assistant`.
  - Sends `response_format: { type: 'json_object' }` for `openai` when `json` is true; omits it for `lmstudio`.
  - Sends `Authorization: Bearer k`; omits the header when the key is empty.
  - Joins a stream whose bytes are split inside a line and inside the character `é`: `expect(text).toBe('{"a":"é"}')`.
  - Ignores `reasoning_content` deltas, `: keep-alive` lines and `[DONE]`.
  - Throws the cut-off message on `finish_reason: 'length'`.
  - Throws on an error event inside a 200 stream (`data: {"error":{"message":"boom"}}`), with `boom` in the message.
  - One test per table row. For the 400 case, a body that echoes the key must satisfy `expect(err.message).not.toContain('secret-key')`.
  - `listModels` returns sorted ids from `GET {baseUrl}/models`.
- [ ] **Step 2: Run** `npx jest openaiStyle`. Expected: FAIL.
- [ ] **Step 3: Implement.** `readLines` decodes with `TextDecoder` in streaming mode and flushes the last unterminated line. A connection dropped mid-stream maps to the "Can't reach" message.
- [ ] **Step 4: Run** `npx jest openaiStyle`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): OpenAI-style provider adapter`

---

### Task 3: Ollama adapter

**Files:**
- Create: `services/providers/ollama.js`
- Test: `__tests__/ollama.test.js`

**Interfaces:** Consumes `request`, `readLines`. Produces `generate`, `listModels`, plus `contextSize(text, modelLimit)` → number, throwing `ProviderError` 400.

`contextSize`: tokens = `ceil(utf8Bytes / 3)`; needed = tokens + 8192, rounded up to a multiple of 4096; minimum 8192; limit = `min(32768, modelLimit || 32768)`. If tokens + 2048 exceeds the limit, throw `This text is too long for the local model. Try a shorter text or another provider.` Otherwise return `min(needed, limit)`.

- [ ] **Step 1: Write failing tests:**

```js
expect(contextSize('a'.repeat(30))).toBe(12288);
expect(contextSize('a'.repeat(30), 4096)).toBe(4096);
expect(contextSize('a'.repeat(75000))).toBe(32768);
expect(() => contextSize('a'.repeat(100000))).toThrow(/too long/);
expect(() => contextSize('a'.repeat(9000), 4096)).toThrow(/too long/);
```

  - `generate` reads `POST /api/show` and uses the `model_info` value whose name ends in `.context_length` as `modelLimit`; if that field is absent it uses no limit.
  - `POST /api/chat` carries `stream: true`, `format: 'json'` and `options.num_ctx`; role `model` becomes `assistant`.
  - `message.content` is joined across lines, `message.thinking` is ignored, `done_reason: 'length'` throws the cut-off message, and an `{"error":"…"}` line throws.
  - `listModels` returns sorted names from `GET /api/tags`.
- [ ] **Step 2: Run** `npx jest ollama`. Expected: FAIL.
- [ ] **Step 3: Implement.** The text measured is `system` plus every message.
- [ ] **Step 4: Run** `npx jest ollama`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): Ollama provider adapter`

---

### Task 4: Anthropic adapter

**Files:**
- Create: `services/providers/anthropic.js`
- Modify: `backend/package.json`, `backend/package-lock.json`
- Test: `__tests__/anthropic.test.js`

**Interfaces:** Consumes `providerHttpError`, `ProviderError`. Produces `generate`, `listModels`.

- [ ] **Step 1: Install.** `npm install @anthropic-ai/sdk`, then confirm it loads on Node 20:
  `npx -y node@20 -e "const A=require('@anthropic-ai/sdk'); new A({apiKey:'x'}); console.log(process.version,'ok')"`. Expected: `v20… ok`. If it fails, install the newest version that passes and record it in `docs/DECISIONS.md`.
- [ ] **Step 2: Write failing tests** with the SDK's client mocked and its real error classes kept:
  - `messages.stream` receives `{ model, max_tokens: 32000, system, messages }`, with role `model` sent as `assistant`, and no `temperature` or `thinking`. An empty `system` is omitted.
  - Joins only `text` blocks from `finalMessage()`.
  - `stop_reason: 'refusal'` throws `Anthropic's model declined this request. Try another model.`; `'max_tokens'` throws the cut-off message.
  - `APIConnectionError` → 502 `Can't reach Anthropic. Check your internet connection.`; `AuthenticationError` → the rejected-key message; `RateLimitError` → 429.
  - `listModels` iterates `client.models.list()` and returns ids in the API's order (newest first).
- [ ] **Step 3: Run** `npx jest anthropic`. Expected: FAIL.
- [ ] **Step 4: Implement** with `client.messages.stream(...)` and `finalMessage()`. Check `APIConnectionError` before `APIError`, because it is a subclass.
- [ ] **Step 5: Run** `npx jest anthropic`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(backend): Anthropic provider adapter`

---

### Task 5: Gemini adapter, `ai.js` and routes

**Files:**
- Create: `services/providers/gemini.js`, `services/providers/index.js`
- Rename: `services/gemini.js` → `services/ai.js` (use `git mv`)
- Modify: `routes/upload.js`, `routes/chat.js`
- Test: rename `__tests__/gemini.test.js` → `ai.test.js`; create `geminiAdapter.test.js`, `providers.test.js`; modify `chat.test.js`, `upload.test.js`

**Interfaces:**
- Produces:

```js
// providers/index.js
generateText({ system = '', messages, json = true })  // → Promise<string>, active provider
listModels(id, overrides)                             // → Promise<string[]>
// ai.js: same names and signatures as today
parseSyllabus, parseModuleSupplement, chatSetup, chatReschedule
```

Missing-field messages, all status 400:
- `apiKey`: `Add your {label} API key in Settings.`
- `baseUrl`: `Add the {label} server URL in Settings.`
- `model`: `Choose a model for {label} in Settings.`

`listModels` needs the key and URL but not the model.

- [ ] **Step 1: Write failing tests.**
  - `geminiAdapter`: one message uses `startChat` with empty history; earlier messages are passed as `{ role, parts: [{ text }] }`; `systemInstruction` is set only when `system` is non-empty; finish reason `MAX_TOKENS` throws the cut-off message; an SDK error with `status: 429` maps through `providerHttpError`; Gemini's 400 `API key not valid` maps to the rejected-key message. `listModels` calls `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000` with the key in the `x-goog-api-key` header, keeps models supporting `generateContent`, and strips `models/`.
  - `providers`: each missing-field message; the right adapter receives the resolved config.
  - `ai.test.js`: mock `generateText`. Port every existing feature test. Add:

```js
// a <think> block containing braces before the answer
generateText.mockResolvedValueOnce('<think>try {x}</think>{"message":"Hi","preferences":null}');
expect((await chatSetup(msgs, course, null)).message).toBe('Hi');
// no retry on provider errors
generateText.mockRejectedValueOnce(new ProviderError('nope', 400));
await expect(chatSetup(msgs, course, null)).rejects.toThrow('nope');
expect(generateText).toHaveBeenCalledTimes(1);
// two unusable answers
await expect(chatSetup(msgs, course, null)).rejects.toMatchObject({
  status: 502,
  message: "The AI model didn't answer in the expected format. Try again, or choose a more capable model in Settings.",
});
```

  - `chat` and `upload`: a `ProviderError('x', 429)` gives status 429 and `{ error: 'x' }`; a plain `Error` in `/chat` still gives 500 `Chat failed.`
- [ ] **Step 2: Run** `npm test`. Expected: the new and ported tests FAIL.
- [ ] **Step 3: Implement.** In `ai.js`, replace the four copies of "try, parse, retry" with one helper:
  `askForJSON({ system, messages, retryMessages, validate })`. Prompts stay word for word the same. Rename `geminiResult` in `chat.js` to `setupResult`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Then `grep -rn "services/gemini'" src` prints nothing.
- [ ] **Step 5: Commit** `refactor(backend): route all AI features through the active provider`

---

### Task 6: Settings routes

**Files:**
- Modify: `routes/settings.js`
- Test: `__tests__/settings.test.js`

**Interfaces:**
- Consumes: everything from `lib/settings.js`; `listModels` from `providers/index.js`.
- Produces: the three endpoints in the spec's "API" section. `PUT` returns the same body as `GET`.

- [ ] **Step 1: Rewrite the tests.** Keep the atomic-write, missing-data-dir and never-returns-the-key tests, and add:
  - Fresh install: `provider: 'gemini'`, `ready: false`, 7 providers. With `GEMINI_API_KEY` set: `ready: true`.
  - Saving `ollama` with a model and no key succeeds, `ready: true`. Switching back to `gemini` with a blank key still has `hasKey: true`.
  - 400 for: an unknown provider; `openai` without a key; `openai` without a model; `openai-compatible` without a URL; `baseUrl: 'localhost'`; a non-string field. A rejected save leaves the file unchanged.
  - `openai-compatible` saved with a key, then saved with a new origin and no key: `hasKey: false`, and the old key is gone from disk.
  - A legacy file is converted on save: `geminiApiKey` and the top-level `model` are gone, `providers.gemini` has both.
  - An environment key is never written to disk.
  - `POST /settings/models` returns `{ models }`, passes unsaved values through, writes nothing, and returns a `ProviderError`'s status and message.
- [ ] **Step 2: Run** `npx jest settings.test`. Expected: FAIL.
- [ ] **Step 3: Implement.** An omitted field keeps its saved value; a blank `apiKey` also keeps it. Validate with `resolveConfig` and `missingField` before writing.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): provider settings API and model listing`

---

### Task 7: Settings screen and banner

**Files:**
- Create: `frontend/src/components/AiProviderSettings.jsx`
- Modify: `frontend/src/components/Settings.jsx`, `frontend/src/App.jsx`, `frontend/src/index.css` (only if an existing class won't do)
- Test: `AiProviderSettings.test.jsx`, `Settings.test.jsx`

**Interfaces:** `<AiProviderSettings onSaved={() => void} />`. It owns loading, form state, "Load models" and saving. `Settings` keeps Appearance and renders it.

Copy: heading `AI provider`; labels `Provider`, `Server URL`, `API key`, `Model`; buttons `Load models`, `Save`; results `Found 4 models.` / `No models found.`; banner `Choose an AI provider in Settings to enable syllabus parsing and chat.`

- [ ] **Step 1: Install.** `cd frontend && npm ci && npm test`. Expected: PASS.
- [ ] **Step 2: Write failing tests:**
  - Shows the active provider's saved URL and model.
  - Ollama: URL field, no key field. OpenAI: key field, no URL field. OpenAI-compatible: both.
  - Switching provider shows that provider's saved values and clears the typed key, the model list and messages.
  - "Load models" posts the unsaved values and fills a `<datalist>`; typed model names still work.
  - A model response that arrives after switching provider is ignored.
  - Save is disabled while a required key, URL or model is missing. A saved key counts unless the URL's origin was edited.
  - Save sends `{ provider, apiKey, baseUrl, model }` without blank keys, then shows `Settings saved.` and calls `onSaved`.
  - Server errors appear in a `role="alert"` element.
- [ ] **Step 3: Run** `npm test`. Expected: FAIL.
- [ ] **Step 4: Implement.** In `App.jsx`, replace `hasGeminiKey` with `aiReady`, read from `ready`, initially `true`.
- [ ] **Step 5: Run** `npm test && npm run build`. Expected: PASS, and the build succeeds. `grep -rn hasGeminiKey src` prints nothing.
- [ ] **Step 6: Commit** `feat(frontend): choose an AI provider in Settings`

---

### Task 8: Docker and docs

**Files:**
- Modify: `docker-compose.yml`, `.env.example`, `README.md`, `CLAUDE.md`, `brd.md`, `docs/{API,DATABASE,AI_PROMPTS,FRONTEND,DECISIONS,ERRORS}.md`, and the Gemini comment in `desktop/main.js`

- [ ] **Step 1: Compose.** Pass every variable from the spec with an empty default (`${OPENAI_API_KEY:-}`). Set `OLLAMA_BASE_URL: ${OLLAMA_BASE_URL:-http://host.docker.internal:11434}` and `LMSTUDIO_BASE_URL: ${LMSTUDIO_BASE_URL:-http://host.docker.internal:1234/v1}`. Add `extra_hosts: ["host.docker.internal:host-gateway"]` to the backend.
- [ ] **Step 2: Check** `docker compose config -q`. Expected: no output. If Docker isn't installed, report that this wasn't run.
- [ ] **Step 3: Update the docs** listed in the spec. The README gets a provider table (what you need, where to get it), the Linux listening note, and "Adding a provider" (one catalog entry). `DECISIONS.md` records approach A and why `openai` isn't used.
- [ ] **Step 4: Check** `grep -rniE "gemini" README.md CLAUDE.md brd.md docs/*.md`. Every remaining line must describe Gemini as one option, or be in the historical `PLAN.md`.
- [ ] **Step 5: Commit** `docs: document AI providers and Docker setup`

---

### Task 9: Check it in the real app

- [ ] **Step 1:** Run both test suites and the frontend build. Expected: all pass.
- [ ] **Step 2:** Start the backend with a temporary `DATA_DIR`, and the frontend. Screenshot Settings for Ollama, OpenAI and OpenAI-compatible in light and dark themes, and the banner.
- [ ] **Step 3:** With LM Studio stopped, click "Load models". Expected: `Can't reach LM Studio at http://localhost:1234/v1. Is it running?`
- [ ] **Step 4:** If LM Studio has a model installed, start its server, choose the model in Settings, upload `docs/sample-syllabi/cs2114-data-structures.pdf`, finish setup chat and reschedule once. Also send a text longer than the loaded context and record whether LM Studio returns an error or cuts it off.
- [ ] **Step 5:** Put a `settings.json` in the old format in `DATA_DIR` and confirm Gemini is still selected with its key.
- [ ] **Step 6:** Report which providers ran live and which were only tested with mocks.
