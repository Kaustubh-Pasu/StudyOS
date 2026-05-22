const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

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
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  });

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
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  });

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

module.exports = { parseSyllabus, parseModuleSupplement };
