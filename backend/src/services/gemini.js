const fs = require('fs');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { settingsFilePath } = require('../lib/paths');

// Settings are re-read from disk on every call (not cached at module load) so
// a key saved via the Settings UI takes effect immediately, with no restart.
function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFilePath(), 'utf8'));
  } catch {
    return {};
  }
}

function resolveApiKey() {
  const settings = readSettings();
  const key =
    (settings.geminiApiKey && settings.geminiApiKey.trim()) ||
    (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
  if (!key) {
    const err = new Error('Gemini API key not set. Add it in Settings.');
    err.status = 400;
    throw err;
  }
  return key;
}

function resolveModelName() {
  const settings = readSettings();
  return settings.model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

// Builds a fresh client + model per call so key/model resolution always
// reflects the current settings.json (or env vars), never a stale value
// captured at module load.
function getModel(extra = {}) {
  const client = new GoogleGenerativeAI(resolveApiKey());
  return client.getGenerativeModel({ model: resolveModelName(), ...extra });
}

const SCHEMA = `{
  "modules": [
    {
      "name": "string (module or unit name)",
      "concepts": [
        {
          "name": "string (concept name)",
          "difficulty": number (integer 1-5, 1=easiest, 5=hardest)
        }
      ],
      "assessmentDates": [
        {
          "type": "quiz|exam|midterm|final|assignment",
          "date": "YYYY-MM-DD or null",
          "description": "string"
        }
      ]
    }
  ]
}`;

function firstPrompt(text) {
  return `You are a syllabus parser. Extract the course structure from the syllabus below and return ONLY valid JSON matching this exact schema. Do not include markdown, code blocks, or any explanation — return the raw JSON object only.

Schema:
${SCHEMA}

Rules:
- difficulty must be an integer from 1 to 5
- dates must be in YYYY-MM-DD format or null if not found
- Include ALL modules and concepts you can identify
- assessmentDates may be an empty array if none are found

Syllabus:
${text}`;
}

function retryPrompt(text) {
  return `RETURN ONLY RAW JSON. No markdown. No \`\`\`json. No explanation. No text before or after the JSON object.

Required schema (follow exactly):
{"modules":[{"name":"string","concepts":[{"name":"string","difficulty":1}],"assessmentDates":[{"type":"string","date":"YYYY-MM-DD","description":"string"}]}]}

Parse this syllabus:
${text}`;
}

function extractJSON(text) {
  const trimmed = text.trim();

  try {
    return JSON.parse(trimmed);
  } catch {}

  // Strip markdown fences
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/im, '')
    .replace(/```\s*$/m, '')
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {}

  // Find the outermost JSON object
  const match = trimmed.match(/\{[\s\S]*\}/);
  if (match) return JSON.parse(match[0]);

  throw new Error('Could not extract valid JSON from Gemini response');
}

function validate(data) {
  if (!data || !Array.isArray(data.modules)) {
    throw new Error('Response missing modules array');
  }
  for (const mod of data.modules) {
    if (typeof mod.name !== 'string') throw new Error('Module missing name');
    if (!Array.isArray(mod.concepts)) throw new Error('Module missing concepts');
    for (const c of mod.concepts) {
      if (typeof c.name !== 'string') throw new Error('Concept missing name');
      const d = Number(c.difficulty);
      if (!Number.isInteger(d) || d < 1 || d > 5) {
        c.difficulty = Math.min(5, Math.max(1, Math.round(d) || 3));
      } else {
        c.difficulty = d;
      }
    }
    if (!Array.isArray(mod.assessmentDates)) mod.assessmentDates = [];
  }
}

async function parseSyllabus(syllabusText) {
  const model = getModel();

  const first = await model.generateContent(firstPrompt(syllabusText));
  try {
    const data = extractJSON(first.response.text());
    validate(data);
    return data;
  } catch (err) {
    console.warn('First parse attempt failed:', err.message, '— retrying');
  }

  const retry = await model.generateContent(retryPrompt(syllabusText));
  const data = extractJSON(retry.response.text());
  validate(data);
  return data;
}

function supplementPrompt(moduleNames, text) {
  return `You are a study material parser. Extract concepts for the following modules from the material below. Return ONLY valid JSON matching this exact schema. Do not include markdown, code blocks, or any explanation — return the raw JSON object only.

Schema:
${SCHEMA}

Rules:
- Include ONLY the modules listed in the target list below, by their exact names
- difficulty must be an integer from 1 to 5
- assessmentDates must be an empty array
- If no concepts are found for a module, include it with an empty concepts array

Target modules:
${moduleNames.map((n, i) => `${i + 1}. ${n}`).join('\n')}

Material:
${text}`;
}

function validateSupplement(data) {
  if (!data || !Array.isArray(data.modules)) {
    throw new Error('Supplement response missing modules array');
  }
  for (const mod of data.modules) {
    if (typeof mod.name !== 'string') throw new Error('Module missing name');
    if (!Array.isArray(mod.concepts)) mod.concepts = [];
    for (const c of mod.concepts) {
      if (typeof c.name !== 'string') throw new Error('Concept missing name');
      const d = Number(c.difficulty);
      if (!Number.isInteger(d) || d < 1 || d > 5) {
        c.difficulty = Math.min(5, Math.max(1, Math.round(d) || 3));
      } else {
        c.difficulty = d;
      }
    }
    if (!Array.isArray(mod.assessmentDates)) mod.assessmentDates = [];
  }
}

async function parseModuleSupplement(moduleNames, supplementText) {
  const model = getModel();

  const first = await model.generateContent(supplementPrompt(moduleNames, supplementText));
  try {
    const data = extractJSON(first.response.text());
    validateSupplement(data);
    return data;
  } catch (err) {
    console.warn('First supplement parse failed:', err.message, '— retrying');
  }

  const retryText = `RETURN ONLY RAW JSON. No markdown. No \`\`\`json. No explanation.

Required schema: {"modules":[{"name":"string","concepts":[{"name":"string","difficulty":1}],"assessmentDates":[]}]}

Target modules: ${moduleNames.join(', ')}

Material:
${supplementText}`;

  const retry = await model.generateContent(retryText);
  const data = extractJSON(retry.response.text());
  validateSupplement(data);
  return data;
}

function chatSetupSystemPrompt(course, existingPrefs) {
  const courseInfo = course
    ? `The course being set up is: "${course.name}" (ID: ${course.id}).`
    : 'The user is revisiting to update their existing preferences. No specific new course is being added.';

  const prefsInfo = existingPrefs
    ? `Existing preferences on file: ${JSON.stringify(existingPrefs)}. Open by summarising the current settings and asking what the user would like to change.`
    : 'No preferences have been set yet. Start by greeting the user and asking which days of the week they are available to study.';

  return `You are a study setup assistant for StudyOS, helping a student configure their study schedule.

${courseInfo}

${prefsInfo}

Your goal is to collect the following through natural conversation, one question at a time:
1. availableDays — which days of the week they can study (e.g. ["Monday", "Wednesday", "Friday"])
2. dailyHours — how many hours per day they plan to study (a positive number)
${course ? `3. studyMode for "${course.name}" — either "on-pace" (match the class schedule) or "ahead" (complete modules before class covers them)` : '3. Any updates to existing settings the user wants to make'}

Keep preferences null until ALL required inputs are confirmed.

CRITICAL: You MUST always respond with ONLY valid JSON — no markdown, no code fences, no text outside the JSON:
{"message": "your conversational reply here", "preferences": null}

When you have collected and confirmed all required information, respond with:
{"message": "summary of what was set up", "preferences": {"availableDays": [...], "dailyHours": <number>, "courseModes": {"<courseId>": "<on-pace|ahead>"}}}`;
}

const VALID_DAYS = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
const VALID_MODES = new Set(['on-pace', 'ahead']);

function validateChatResponse(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Chat response must be a JSON object');
  }
  if (typeof data.message !== 'string') throw new Error('Response missing message string');
  if (data.preferences !== null && typeof data.preferences !== 'object') {
    throw new Error('preferences must be null or an object');
  }
  if (data.preferences) {
    const { availableDays, dailyHours, courseModes } = data.preferences;
    if (!Array.isArray(availableDays) || availableDays.length === 0 ||
        !availableDays.every((d) => VALID_DAYS.has(d))) {
      throw new Error('preferences.availableDays must be a non-empty array of weekday names');
    }
    if (!Number.isFinite(dailyHours) || dailyHours <= 0 || dailyHours > 24) {
      throw new Error('preferences.dailyHours must be a positive number up to 24');
    }
    if (typeof courseModes !== 'object' || courseModes === null) {
      throw new Error('preferences.courseModes must be an object');
    }
    for (const mode of Object.values(courseModes)) {
      if (!VALID_MODES.has(mode)) {
        throw new Error('preferences.courseModes values must be "on-pace" or "ahead"');
      }
    }
  }
}

async function chatSetup(messages, course, existingPrefs) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('chatSetup requires at least one message');
  }
  const model = getModel({ systemInstruction: chatSetupSystemPrompt(course, existingPrefs) });

  const history = messages.slice(0, -1).map((m) => ({
    role: m.role,
    parts: [{ text: m.content }],
  }));
  const lastContent = messages[messages.length - 1].content;

  const first = await model.startChat({ history }).sendMessage(lastContent);
  try {
    const data = extractJSON(first.response.text());
    validateChatResponse(data);
    return data;
  } catch (err) {
    console.warn('First chat parse failed:', err.message, '— retrying');
  }

  const retryContent = `${lastContent}\n\nIMPORTANT: Respond ONLY with raw JSON matching exactly one of these shapes:\n{"message":"your reply","preferences":null}\n{"message":"summary","preferences":{"availableDays":[...],"dailyHours":2,"courseModes":{"id":"on-pace"}}}`;
  const retry = await model.startChat({ history }).sendMessage(retryContent);
  const data = extractJSON(retry.response.text());
  validateChatResponse(data);
  return data;
}

const VALID_ACTIONS = new Set(['none', 'reschedule', 'update_preferences']);

function validateRescheduleResponse(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Reschedule response must be a JSON object');
  }
  if (typeof data.message !== 'string') throw new Error('Response missing message string');
  if (!VALID_ACTIONS.has(data.action)) {
    throw new Error('action must be "none", "reschedule", or "update_preferences"');
  }
  if (data.action === 'reschedule') {
    if (
      !data.rescheduleFromDate ||
      typeof data.rescheduleFromDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(data.rescheduleFromDate)
    ) {
      throw new Error('rescheduleFromDate must be a non-null YYYY-MM-DD string when action is "reschedule"');
    }
  }
  if (data.action === 'update_preferences') {
    if (!data.preferenceUpdates || typeof data.preferenceUpdates !== 'object') {
      throw new Error('preferenceUpdates must be a non-null object when action is "update_preferences"');
    }
    validateChatResponse({ message: 'check', preferences: data.preferenceUpdates });
  }
}

function chatRescheduleSystemPrompt(preferences, scheduleSummary) {
  return `You are a study schedule assistant. A student wants to adjust their existing study plan.

Current preferences:
${JSON.stringify(preferences, null, 2)}

Schedule summary:
${JSON.stringify(scheduleSummary, null, 2)}

Respond ONLY with valid JSON — no markdown, no code fences, no text outside the JSON:
{"message":"your reply","action":"none","preferenceUpdates":null,"rescheduleFromDate":null}

Possible action values:
- "none" — still gathering info or nothing to change
- "reschedule" — user missed days; re-run schedule from a given date
- "update_preferences" — user changed availability/hours/modes

Rules:
- For missed days: set action "reschedule", rescheduleFromDate to the first missed date (YYYY-MM-DD)
- For preference changes: set action "update_preferences", preferenceUpdates to the FULL merged preferences object (existing + changes). Shape: {"availableDays":[...],"dailyHours":N,"courseModes":{"id":"on-pace|ahead"}}
- Confirm the change in your message before setting a non-"none" action
- Keep action "none" while still gathering info`;
}

async function chatReschedule(messages, preferences, scheduleSummary) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('chatReschedule requires at least one message');
  }
  const model = getModel({ systemInstruction: chatRescheduleSystemPrompt(preferences, scheduleSummary) });

  const history = messages.slice(0, -1).map((m) => ({
    role: m.role,
    parts: [{ text: m.content }],
  }));
  const lastContent = messages[messages.length - 1].content;

  const first = await model.startChat({ history }).sendMessage(lastContent);
  try {
    const data = extractJSON(first.response.text());
    validateRescheduleResponse(data);
    return data;
  } catch (err) {
    console.warn('First reschedule chat parse failed:', err.message, '— retrying');
  }

  const retryContent = `${lastContent}\n\nIMPORTANT: Respond ONLY with raw JSON:\n{"message":"reply","action":"none","preferenceUpdates":null,"rescheduleFromDate":null}`;
  const retry = await model.startChat({ history }).sendMessage(retryContent);
  const data = extractJSON(retry.response.text());
  validateRescheduleResponse(data);
  return data;
}

module.exports = { parseSyllabus, parseModuleSupplement, chatSetup, chatReschedule };
